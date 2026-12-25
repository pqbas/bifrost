import { existsSync } from "node:fs";
import { API_TOKEN_HEADER, SYSTEM_API, SYSTEM_CONTROL_HEADER, type DrainRequest, type SystemInfoResponse } from "@bifrost/shared";
import { readApiToken, type AppPaths } from "./paths.js";
import { isAlive, logTail, readRuntime, spawnServer, type RuntimeInfo } from "./runtime.js";

export interface RunningServer extends RuntimeInfo {
  info: SystemInfoResponse;
}

export interface EnsureOptions {
  paths: AppPaths;
  /** The version the caller wants; a server of another version is asked to hand over when idle. */
  versionId: string;
  /** False for `bifrost mcp`: any running server will do, so an old MCP never restarts a newer server. */
  exact: boolean;
  timeoutMs?: number;
}

export interface EnsureResult {
  url: string;
  versionId: string;
  /** Another version is busy with a Terraform operation; it stays until that ends, then the new one starts. */
  upgradePending: boolean;
}

export const START_FAILURE = "bifrost: the server could not start:";

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const authHeaders = (paths: AppPaths, url: string): Record<string, string> => {
  const token = readApiToken(paths, url);
  return token ? { [API_TOKEN_HEADER]: token } : {};
};

export async function systemInfo(paths: AppPaths, url: string, timeoutMs = 1500): Promise<SystemInfoResponse | null> {
  try {
    const res = await fetch(new URL(SYSTEM_API.info, url), { headers: authHeaders(paths, url), signal: AbortSignal.timeout(timeoutMs) });
    return res.ok ? ((await res.json()) as SystemInfoResponse) : null;
  } catch {
    return null;
  }
}

export async function findRunning(paths: AppPaths): Promise<RunningServer | null> {
  const runtime = readRuntime(paths);
  if (!runtime || !isAlive(runtime.pid)) return null;
  const info = await systemInfo(paths, runtime.url);
  return info && info.pid === runtime.pid ? { ...runtime, info } : null;
}

export async function requestDrain(paths: AppPaths, url: string, restart: boolean): Promise<boolean> {
  try {
    const body: DrainRequest = { restart };
    const res = await fetch(new URL(SYSTEM_API.drain, url), {
      method: "POST",
      headers: { "content-type": "application/json", [SYSTEM_CONTROL_HEADER]: "1", ...authHeaders(paths, url) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(3000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function waitFor<T>(check: () => Promise<T | null>, timeoutMs: number, stillHope: () => boolean = () => true): Promise<T | null> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const value = await check();
    if (value) return value;
    if (!stillHope()) return null;
    await sleep(200);
  }
  return null;
}

/** The binary that starts a server: the installed one through Current, else this very binary. */
export const launcher = (paths: AppPaths): string => (existsSync(paths.currentBin) ? paths.currentBin : process.execPath);

/**
 * Returns a running server, starting one when there's none. A server of another version is never killed:
 * it's asked to drain, and it stops (starting the installed version) as soon as no deploy is running.
 */
export async function ensureServer(options: EnsureOptions): Promise<EnsureResult> {
  const { paths, versionId, exact } = options;
  const timeoutMs = options.timeoutMs ?? 30_000;
  const running = await findRunning(paths);
  if (running) {
    if (!exact || running.versionId === versionId) return { url: running.url, versionId: running.versionId, upgradePending: false };
    await requestDrain(paths, running.url, true);
    if (running.info.busy) return { url: running.url, versionId: running.versionId, upgradePending: true };
    await waitFor(async () => (isAlive(running.pid) ? null : true), 15_000);
  }
  const wanted = async (): Promise<RunningServer | null> => {
    const found = await findRunning(paths);
    return found && (!exact || found.versionId === versionId) ? found : null;
  };
  const handedOver = running ? await waitFor(wanted, 3000) : null;
  if (handedOver) return { url: handedOver.url, versionId: handedOver.versionId, upgradePending: false };
  const { pid, logOffset } = spawnServer(paths, launcher(paths));
  const started = await waitFor(wanted, timeoutMs, () => (pid !== undefined && isAlive(pid)) || readRuntime(paths) !== null);
  if (started) return { url: started.url, versionId: started.versionId, upgradePending: false };
  const tail = logTail(paths, logOffset);
  const reason = tail.split("\n").reverse().find((line) => line.startsWith(START_FAILURE))?.slice(START_FAILURE.length).trim();
  throw new Error(reason ?? `El servidor de Bifrost no arrancó.${tail ? `\n\nÚltimas líneas de ${paths.serverLog}:\n${tail}` : ""}`);
}
