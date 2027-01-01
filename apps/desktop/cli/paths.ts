import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { readFileSync } from "node:fs";
import { resolveApiTokenFile } from "@bifrost/shared";

/** The bundle identifier of Bifrost.app; it names the Application Support folder. Keep it in step with tauri.conf.json. */
export const BUNDLE_ID = "com.bifrost.desktop";
/** Port the packaged server prefers, away from the 4000/5173 of a source checkout. Taken → any free port. */
export const DEFAULT_APP_PORT = 47210;
/** Installed versions kept for rollback, besides the current and the running one. */
export const KEEP_VERSIONS = 3;
export const BINARY_NAME = "bifrost";

export interface AppPaths {
  support: string;
  serverDir: string;
  versionsDir: string;
  /** Symlink to `Versions/<id>`, swapped atomically on install. Claude's MCP config points through it. */
  current: string;
  currentBin: string;
  /** Written by the running server: pid, port, URL and version. */
  runtimeFile: string;
  /** Held by the one server allowed to serve the projects folder. */
  lockFile: string;
  logsDir: string;
  serverLog: string;
}

/** `BIFROST_APP_SUPPORT_DIR` isolates everything (tests, a second install) from the real Application Support. */
export function appPaths(env: Record<string, string | undefined> = process.env): AppPaths {
  const support = env.BIFROST_APP_SUPPORT_DIR?.trim()
    ? resolve(env.BIFROST_APP_SUPPORT_DIR.trim())
    : join(homedir(), "Library", "Application Support", BUNDLE_ID);
  const serverDir = join(support, "server");
  const current = join(serverDir, "Current");
  const logsDir = join(support, "logs");
  return {
    support,
    serverDir,
    versionsDir: join(serverDir, "Versions"),
    current,
    currentBin: join(current, BINARY_NAME),
    runtimeFile: join(serverDir, "server.json"),
    lockFile: join(serverDir, "server.lock"),
    logsDir,
    serverLog: join(logsDir, "server.log"),
  };
}

export function tokenFileFor(paths: AppPaths, url: string, env: Record<string, string | undefined> = process.env): string {
  const port = new URL(url).port || "80";
  return resolveApiTokenFile({ env: { ...env, BIFROST_APP_SUPPORT_DIR: paths.support }, platform: process.platform, home: homedir() }, port);
}

export function readApiToken(paths: AppPaths, url: string): string | null {
  try {
    return readFileSync(tokenFileFor(paths, url), "utf8").trim() || null;
  } catch {
    return null;
  }
}
