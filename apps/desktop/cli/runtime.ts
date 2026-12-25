import { closeSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { spawn } from "node:child_process";
import { dirname } from "node:path";
import type { AppPaths } from "./paths.js";

export interface RuntimeInfo {
  pid: number;
  port: number;
  url: string;
  versionId: string;
  startedAt: string;
}

export function isAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

export function readRuntime(paths: AppPaths): RuntimeInfo | null {
  try {
    const raw = JSON.parse(readFileSync(paths.runtimeFile, "utf8")) as Partial<RuntimeInfo>;
    return typeof raw.pid === "number" && typeof raw.url === "string" && typeof raw.versionId === "string" ? (raw as RuntimeInfo) : null;
  } catch {
    return null;
  }
}

export function writeRuntime(paths: AppPaths, info: RuntimeInfo): void {
  mkdirSync(dirname(paths.runtimeFile), { recursive: true });
  const tmp = `${paths.runtimeFile}.tmp-${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify(info, null, 2)}\n`);
  renameSync(tmp, paths.runtimeFile);
}

/** Removes the runtime file and the lock, but only while they still belong to this process. */
export function releaseRuntime(paths: AppPaths): void {
  if (readRuntime(paths)?.pid === process.pid) rmSync(paths.runtimeFile, { force: true });
  if (lockOwner(paths) === process.pid) rmSync(paths.lockFile, { force: true });
}

function lockOwner(paths: AppPaths): number | null {
  try {
    return Number(readFileSync(paths.lockFile, "utf8").trim()) || null;
  } catch {
    return null;
  }
}

/** One server per projects folder: the lock file holds the owner's pid, and a dead owner's lock is taken over. */
export function acquireLock(paths: AppPaths): boolean {
  mkdirSync(dirname(paths.lockFile), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      writeFileSync(paths.lockFile, String(process.pid), { flag: "wx" });
      return true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      const owner = lockOwner(paths);
      if (owner === process.pid) return true;
      if (owner && isAlive(owner)) return false;
      rmSync(paths.lockFile, { force: true });
    }
  }
  return false;
}

const LOG_ROTATE_BYTES = 5 * 1024 * 1024;

function rotateLog(file: string): void {
  try {
    if (statSync(file).size > LOG_ROTATE_BYTES) renameSync(file, `${file}.1`);
  } catch {
    return;
  }
}

/**
 * Starts `<binary> serve` in its own session with output to the log, and doesn't wait for it: the server must
 * outlive the app window, `bifrost mcp` and whoever else started it.
 */
export function spawnServer(paths: AppPaths, binary: string): { pid: number | undefined; logOffset: number } {
  mkdirSync(paths.logsDir, { recursive: true });
  rotateLog(paths.serverLog);
  const out = openSync(paths.serverLog, "a");
  try {
    const logOffset = statSync(paths.serverLog).size;
    const child = spawn(binary, ["serve"], { detached: true, stdio: ["ignore", out, out], env: process.env });
    child.unref();
    return { pid: child.pid, logOffset };
  } finally {
    closeSync(out);
  }
}

export function logTail(paths: AppPaths, fromByte = 0, lines = 15): string {
  try {
    return readFileSync(paths.serverLog).subarray(fromByte).toString("utf8").trimEnd().split("\n").slice(-lines).join("\n");
  } catch {
    return "";
  }
}
