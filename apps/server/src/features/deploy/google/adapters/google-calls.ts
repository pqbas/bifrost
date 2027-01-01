import type { GcpTarget } from "@bifrost/shared";
import { CloudCheckFailure } from "#server/features/deploy/check/domain/failures.js";
import { isRecord, type JsonRecord } from "#server/features/deploy/check/domain/json.js";
import { googleCheckFailure } from "../domain/check-failure.js";
import type { GoogleAccounts } from "../domain/ports.js";
import { accessToken, type Answer, type Fetch } from "./gcloud-cli.js";

const REQUEST_TIMEOUT_MS = 30_000;

export function ensureAnswered({ status, body }: Answer): JsonRecord {
  if (status === 401) throw new CloudCheckFailure("login_required");
  if (status === 403) throw new CloudCheckFailure("access_denied");
  if (status !== 200 || !isRecord(body)) throw new CloudCheckFailure("check_failed", { reason: `HTTP status ${status}` });
  return body;
}

export class GoogleCalls {
  constructor(
    private readonly binary: string,
    private readonly accounts: GoogleAccounts,
    private readonly fetch: Fetch = (url, init) => globalThis.fetch(url, init),
  ) {}

  async signIn(place: GcpTarget): Promise<string> {
    try {
      await this.accounts.identity(place);
      return await accessToken(this.binary);
    } catch (err) {
      throw googleCheckFailure(err, this.binary);
    }
  }

  async get(url: string, token: string, { project }: GcpTarget, signal: AbortSignal): Promise<Answer> {
    try {
      const res = await this.fetch(url, {
        headers: { authorization: `Bearer ${token}`, "x-goog-user-project": project },
        signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
        redirect: "error",
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    } catch {
      signal.throwIfAborted();
      throw new CloudCheckFailure("no_answer");
    }
  }
}
