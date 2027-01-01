import type { GcpBilling, GcpIdentity, GcpProject, GcpProjectsResponse, GcpTarget } from "@bifrost/shared";
import { DomainError, InvalidInput } from "#server/shared/errors.js";
import { googleErrors } from "../domain/errors.js";
import type { GoogleAccounts, GoogleSecretValues } from "../domain/ports.js";
import { cleanEnv, type BaseEnv } from "#server/features/deploy/adapters/process-env.js";

const COMMAND_TIMEOUT_MS = 30_000;
const REQUEST_TIMEOUT_MS = 15_000;
const MESSAGE_MAX = 300;
const PAGES_MAX = 20;
const USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";
const PROJECTS_URL = "https://cloudresourcemanager.googleapis.com/v3/projects";
/** Shell exit codes for a wrapper whose real command can't be run. */
const NOT_RUNNABLE = new Set([126, 127]);
const NETWORK_PROBLEM = /unable to find the server|failed to establish|max retries|connection (refused|reset|aborted|error)|network is unreachable|timed? ?out|name resolution|getaddrinfo/i;

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

interface CommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export interface Answer {
  status: number;
  body: unknown;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** A token makes `gcloud` act as the login that Terraform uses, not as the active account of `gcloud config`. */
export const gcloudEnv = (base: BaseEnv, token?: string): Record<string, string> => ({
  ...cleanEnv(base),
  CLOUDSDK_CORE_DISABLE_PROMPTS: "1",
  ...(token ? { CLOUDSDK_AUTH_ACCESS_TOKEN: token } : {}),
});

function spawnGcloud(binary: string, args: string[], env: Record<string, string>, input: string | undefined) {
  try {
    return Bun.spawn([binary, ...args], { env, stdin: input === undefined ? "ignore" : new Blob([input]), stdout: "pipe", stderr: "pipe", timeout: COMMAND_TIMEOUT_MS });
  } catch {
    throw googleErrors.missing(binary);
  }
}

async function runGcloud(binary: string, args: string[], env: Record<string, string>, input?: string): Promise<CommandResult> {
  const proc = spawnGcloud(binary, args, env, input);
  const [stdout, stderr, exitCode] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  if (NOT_RUNNABLE.has(exitCode)) throw googleErrors.missing(binary);
  return { exitCode, stdout, stderr, timedOut: proc.signalCode !== null };
}

/** Token of the Application Default Credentials. It lives only in memory and never reaches an error or a log. */
export async function accessToken(binary: string): Promise<string> {
  const { exitCode, stdout, stderr, timedOut } = await runGcloud(binary, ["auth", "application-default", "print-access-token"], gcloudEnv(process.env));
  const token = stdout.trim();
  if (exitCode === 0 && token) return token;
  if (timedOut) throw googleErrors.unreachable("gcloud took too long to answer");
  if (NETWORK_PROBLEM.test(stderr)) throw googleErrors.unreachable("gcloud could not reach Google");
  throw googleErrors.loginRequired();
}

export function isServiceDisabled({ status, body }: Answer): boolean {
  if (status !== 403 || !isRecord(body) || !isRecord(body.error)) return false;
  const details = Array.isArray(body.error.details) ? body.error.details : [];
  return details.some((d) => isRecord(d) && d.reason === "SERVICE_DISABLED");
}

function billingOf({ status, body }: Answer, project: string): GcpBilling {
  if (status !== 200 || !isRecord(body)) return "unchecked";
  if (body.billingEnabled === true) return "active";
  const omittedBecauseFalse = body.billingEnabled === undefined && body.projectId === project;
  return body.billingEnabled === false || omittedBecauseFalse ? "missing" : "unchecked";
}

const unexpected = ({ status }: Answer): DomainError => googleErrors.checkFailed(`Google answered with status ${status}`);

export class GcloudCli implements GoogleAccounts {
  constructor(
    private readonly binary: string,
    private readonly fetch: Fetch = (url, init) => globalThis.fetch(url, init),
  ) {}

  async projects(): Promise<GcpProjectsResponse> {
    const token = await accessToken(this.binary);
    const [account, projects] = await Promise.all([this.emailOf(token), this.activeProjects(token)]);
    return { account, projects: projects.sort((a, b) => (a.id < b.id ? -1 : 1)) };
  }

  async identity(target: GcpTarget | null): Promise<GcpIdentity> {
    const token = await accessToken(this.binary);
    if (!target) throw googleErrors.targetMissing();
    const [account, accessible] = await Promise.all([this.emailOf(token), this.canAccess(token, target.project)]);
    if (!accessible) throw googleErrors.projectInaccessible(account, target.project);
    return { account, project: target.project, region: target.region };
  }

  async billing(project: string): Promise<GcpBilling> {
    const url = `https://cloudbilling.googleapis.com/v1/projects/${encodeURIComponent(project)}/billingInfo`;
    try {
      const token = await accessToken(this.binary);
      const answer = await this.get(url, token);
      return billingOf(isServiceDisabled(answer) ? await this.get(url, token, project) : answer, project);
    } catch {
      return "unchecked";
    }
  }

  private async emailOf(token: string): Promise<string> {
    const answer = await this.get(USERINFO_URL, token);
    if (answer.status !== 200) throw unexpected(answer);
    if (!isRecord(answer.body) || typeof answer.body.email !== "string" || !answer.body.email) throw googleErrors.checkFailed("Google did not return the email of the account");
    return answer.body.email;
  }

  private async activeProjects(token: string): Promise<GcpProject[]> {
    const found: GcpProject[] = [];
    let pageToken = "";
    for (let page = 0; page < PAGES_MAX; page++) {
      const query = new URLSearchParams({ query: "state:ACTIVE", pageSize: "500", ...(pageToken ? { pageToken } : {}) });
      const answer = await this.get(`${PROJECTS_URL}:search?${query}`, token);
      if (answer.status !== 200 || !isRecord(answer.body)) throw unexpected(answer);
      for (const p of Array.isArray(answer.body.projects) ? answer.body.projects : [])
        if (isRecord(p) && typeof p.projectId === "string" && p.state === "ACTIVE") found.push({ id: p.projectId, name: typeof p.displayName === "string" && p.displayName ? p.displayName : p.projectId });
      pageToken = typeof answer.body.nextPageToken === "string" ? answer.body.nextPageToken : "";
      if (!pageToken) break;
    }
    return found;
  }

  private async canAccess(token: string, project: string): Promise<boolean> {
    const url = `${PROJECTS_URL}/${encodeURIComponent(project)}`;
    let answer = await this.get(url, token);
    // The login is billed to some project, and Resource Manager may be off there. Asking on behalf of the target tells whether the account can use it.
    if (isServiceDisabled(answer)) answer = await this.get(url, token, project);
    // Google answers this only to an account that can use the project. The deploy enables the API.
    if (isServiceDisabled(answer)) return true;
    if (answer.status === 403 || answer.status === 404) return false;
    if (answer.status !== 200 || !isRecord(answer.body)) throw unexpected(answer);
    return answer.body.state === "ACTIVE";
  }

  private async get(url: string, token: string, billedProject?: string): Promise<Answer> {
    let answer: Answer;
    try {
      const res = await this.fetch(url, {
        headers: { authorization: `Bearer ${token}`, ...(billedProject ? { "x-goog-user-project": billedProject } : {}) },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        redirect: "error",
      });
      answer = { status: res.status, body: await res.json().catch(() => null) };
    } catch (err) {
      const timedOut = err instanceof Error && err.name === "TimeoutError";
      throw googleErrors.unreachable(timedOut ? "Google took too long to answer" : "could not connect to Google");
    }
    if (answer.status === 401) throw googleErrors.loginRequired();
    return answer;
  }
}

const firstLines = (text: string): string => text.trim().split("\n").filter(Boolean).slice(0, 3).join(" ").slice(0, MESSAGE_MAX).replace(/^ERROR:\s*/, "").replace(/[.\s]+$/, "");

export class GcloudSecrets implements GoogleSecretValues {
  constructor(private readonly binary: string) {}

  async put(target: GcpTarget, secretName: string, value: string): Promise<void> {
    const token = await accessToken(this.binary);
    const secret = secretName.split("/").at(-1) ?? secretName;
    const { exitCode, stderr } = await runGcloud(
      this.binary,
      ["secrets", "versions", "add", secret, `--project=${target.project}`, "--data-file=-", "--quiet"],
      gcloudEnv(process.env, token),
      value,
    );
    if (exitCode === 0) return;
    const reason = stderr.includes(value) || stderr.includes(token) ? "" : firstLines(stderr);
    throw new InvalidInput(`Could not store the key in Google Secret Manager: ${reason || `gcloud exited with code ${exitCode}`}.`);
  }
}
