import { sleep, untilAborted } from "../../../../shared/abort.js";
import { DomainError } from "../../../../shared/errors.js";
import { cloudSqlErrors, SECRET_TIMEOUT, USER_TIMEOUT } from "../domain/cloud-sql-password.js";
import type { CloudSqlPasswords, SqlPasswordPlace } from "../domain/ports.js";
import { accessToken, type Fetch } from "./gcloud-cli.js";

const SECRET_MANAGER = "https://secretmanager.googleapis.com/v1";
const SQL_ADMIN = "https://sqladmin.googleapis.com/v1";
const VERSION_NAME = /^projects\/[^/?#]+\/secrets\/[^/?#]+\/versions\/[^/?#]+$/;
const BUSY_MESSAGE = /another operation|operation .*in progress/i;
const MESSAGE_MAX = 300;
const UNEXPECTED = "Google gave an unexpected answer";
const UNREACHABLE = "could not connect to Google";

export interface GoogleCloudSqlOptions {
  fetch: Fetch;
  secretTimeoutMs: number;
  userTimeoutMs: number;
  pollMs: number;
}

const DEFAULTS: GoogleCloudSqlOptions = {
  fetch: (url, init) => globalThis.fetch(url, init),
  secretTimeoutMs: 30_000,
  userTimeoutMs: 120_000,
  pollMs: 2_000,
};

interface Answer {
  status: number;
  body: Record<string, unknown>;
}

interface Session {
  token: string;
  project: string;
  signal: AbortSignal;
}

interface Limit {
  ms: number;
  timeoutReason: string;
  fail: (reason: string) => DomainError;
}

class SafeToShow extends Error {}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const records = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isRecord) : []);
const toBase64 = (value: string): string => Buffer.from(value, "utf8").toString("base64");
const inUrl = encodeURIComponent;

const errorOf = ({ body }: Answer): Record<string, unknown> => (isRecord(body.error) ? body.error : {});

function refusal(status: number, message: unknown, secrets: readonly string[]): SafeToShow {
  const text = typeof message === "string" ? message : "";
  const repeatsSecret = secrets.some((s) => text.includes(s));
  const shown = text.replace(/\s+/g, " ").trim().slice(0, MESSAGE_MAX).replace(/[.\s]+$/, "");
  return new SafeToShow(repeatsSecret || !shown ? `HTTP status ${status}` : shown);
}

function ensureOk(answer: Answer, secrets: readonly string[]): void {
  if (answer.status < 200 || answer.status > 299) throw refusal(answer.status, errorOf(answer).message, secrets);
}

function isBusy(answer: Answer): boolean {
  const { errors, message } = errorOf(answer);
  const saysBusy = records(errors).some((e) => e.reason === "operationInProgress") || (typeof message === "string" && BUSY_MESSAGE.test(message));
  return answer.status === 409 && saysBusy;
}

const vanishedSinceListed = (access: Answer): boolean => access.status === 400 && errorOf(access).status === "FAILED_PRECONDITION";

export class GoogleCloudSqlPasswords implements CloudSqlPasswords {
  private readonly options: GoogleCloudSqlOptions;

  constructor(
    private readonly gcloudBin: string,
    options: Partial<GoogleCloudSqlOptions> = {},
  ) {
    this.options = { ...DEFAULTS, ...options };
  }

  read(place: SqlPasswordPlace, secret: string): Promise<string | null> {
    const limit: Limit = { ms: this.options.secretTimeoutMs, timeoutReason: SECRET_TIMEOUT, fail: (reason) => cloudSqlErrors.read(place.label, reason) };
    return this.within(place, limit, async (session) => {
      const latest = await this.call(session, "GET", `${SECRET_MANAGER}/projects/${inUrl(session.project)}/secrets/${inUrl(secret)}/versions/latest`);
      if (latest.status === 404) return null;
      ensureOk(latest, [session.token]);
      const { name, state } = latest.body;
      if (typeof state !== "string" || typeof name !== "string" || !VERSION_NAME.test(name)) throw new SafeToShow(UNEXPECTED);
      if (state !== "ENABLED") return null;

      const access = await this.call(session, "GET", `${SECRET_MANAGER}/${name}:access`);
      if (vanishedSinceListed(access)) return null;
      ensureOk(access, [session.token]);
      const data = isRecord(access.body.payload) ? access.body.payload.data : null;
      if (typeof data !== "string" || !data) throw new SafeToShow(UNEXPECTED);
      return Buffer.from(data, "base64").toString("utf8");
    });
  }

  store(place: SqlPasswordPlace, secret: string, value: string): Promise<void> {
    const limit: Limit = { ms: this.options.secretTimeoutMs, timeoutReason: SECRET_TIMEOUT, fail: (reason) => cloudSqlErrors.store(place.label, reason) };
    return this.within(place, limit, async (session) => {
      const url = `${SECRET_MANAGER}/projects/${inUrl(session.project)}/secrets/${inUrl(secret)}:addVersion`;
      const data = toBase64(value);
      ensureOk(await this.call(session, "POST", url, { payload: { data } }), [session.token, value, data]);
    });
  }

  setUser(place: SqlPasswordPlace, instance: string, userName: string, value: string): Promise<void> {
    const limit: Limit = { ms: this.options.userTimeoutMs, timeoutReason: USER_TIMEOUT, fail: (reason) => cloudSqlErrors.setUser(place.label, userName, reason) };
    return this.within(place, limit, async (session) => {
      const secrets = [session.token, value, toBase64(value)];
      const usersUrl = `${SQL_ADMIN}/projects/${inUrl(session.project)}/instances/${inUrl(instance)}/users`;
      const change = async (): Promise<Answer> => {
        const users = await this.call(session, "GET", usersUrl);
        ensureOk(users, secrets);
        const exists = records(users.body.items).some((u) => u.name === userName);
        const body = { name: userName, password: value };
        return exists ? this.call(session, "PUT", `${usersUrl}?name=${inUrl(userName)}`, body) : this.call(session, "POST", usersUrl, body);
      };
      let operation = await change();
      while (isBusy(operation)) {
        await this.pause(session);
        operation = await change();
      }
      ensureOk(operation, secrets);
      await this.untilDone(session, operation, secrets);
    });
  }

  private async untilDone(session: Session, started: Answer, secrets: readonly string[]): Promise<void> {
    const { name } = started.body;
    let answer = started;
    while (answer.body.status !== "DONE") {
      if (typeof name !== "string" || !name) throw new SafeToShow(UNEXPECTED);
      await this.pause(session);
      answer = await this.call(session, "GET", `${SQL_ADMIN}/projects/${inUrl(session.project)}/operations/${inUrl(name)}`);
      ensureOk(answer, secrets);
    }
    if (answer.body.error) throw refusal(answer.status, records(errorOf(answer).errors)[0]?.message, secrets);
  }

  private async pause({ signal }: Session): Promise<void> {
    await sleep(this.options.pollMs, signal);
    signal.throwIfAborted();
  }

  private async call({ token, project, signal }: Session, method: "GET" | "POST" | "PUT", url: string, body?: unknown): Promise<Answer> {
    signal.throwIfAborted();
    const hasBody = body !== undefined;
    const res = await this.options.fetch(url, {
      method,
      headers: { authorization: `Bearer ${token}`, "x-goog-user-project": project, ...(hasBody ? { "content-type": "application/json" } : {}) },
      ...(hasBody ? { body: JSON.stringify(body) } : {}),
      signal,
      redirect: "error",
    });
    const parsed: unknown = await res.json().catch(() => null);
    return { status: res.status, body: isRecord(parsed) ? parsed : {} };
  }

  private async within<T>({ target, signal }: SqlPasswordPlace, limit: Limit, work: (session: Session) => Promise<T>): Promise<T> {
    signal.throwIfAborted();
    const clock = new AbortController();
    const timer = setTimeout(() => clock.abort(), limit.ms);
    const cancelledOrLate = AbortSignal.any([signal, clock.signal]);
    try {
      const token = await untilAborted(accessToken(this.gcloudBin), cancelledOrLate);
      return await untilAborted(work({ token, project: target.project, signal: cancelledOrLate }), cancelledOrLate);
    } catch (err) {
      if (signal.aborted) throw signal.reason;
      if (clock.signal.aborted) throw limit.fail(limit.timeoutReason);
      throw limit.fail(err instanceof SafeToShow || err instanceof DomainError ? err.message : UNREACHABLE);
    } finally {
      clearTimeout(timer);
    }
  }
}
