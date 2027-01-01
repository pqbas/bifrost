import { createServerLog, type ServerLog } from "../src/log/server-log.js";

export const LOG_TIME = "2026-12-30T15:04:05.123Z";

export interface CapturedLog {
  log: ServerLog;
  entries: string[];
  firstLines: () => string[];
}

export function captureLog(): CapturedLog {
  const entries: string[] = [];
  const log = createServerLog({ env: () => ({}), now: () => new Date(LOG_TIME), write: (_level, entry) => entries.push(entry) });
  return { log, entries, firstLines: () => entries.map((entry) => entry.split("\n")[0]!.slice(LOG_TIME.length + 1)) };
}
