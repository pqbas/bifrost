import type { DeployLogEvent, DeployStatusResponse, LogLine } from "@bifrost/shared";
import { defaultServerLog, loggedMessage, type ServerLog } from "#server/log/server-log.js";
import { LOG_LINES_KEPT } from "../domain/rules.js";
import type { DeployWorkspace } from "../domain/ports.js";

export type DeployEvent = { name: "status"; data: DeployStatusResponse } | { name: "log"; data: DeployLogEvent };
export type DeployListener = (event: DeployEvent) => void;

const LOG_FLUSH_MS = 60;

interface Pending {
  runId: string;
  folder: string;
  lines: LogLine[];
  timer: ReturnType<typeof setTimeout>;
}

export class RunFeed {
  private readonly listeners = new Map<string, Set<DeployListener>>();
  private readonly logs = new Map<string, { runId: string; lines: LogLine[] }>();
  private readonly pending = new Map<string, Pending>();
  private readonly writes = new Map<string, Promise<unknown>>();

  constructor(
    private readonly workspace: DeployWorkspace,
    private readonly log: ServerLog = defaultServerLog,
  ) {}

  subscribe(projectId: string, listener: DeployListener): () => void {
    const set = this.listeners.get(projectId) ?? new Set();
    set.add(listener);
    this.listeners.set(projectId, set);
    return () => set.delete(listener);
  }

  emit(projectId: string, event: DeployEvent): void {
    for (const listener of this.listeners.get(projectId) ?? []) {
      try {
        listener(event);
      } catch (err) {
        this.log.error("deploy", `deploy event listener of project ${projectId} failed: ${loggedMessage(err)}`, { error: err });
      }
    }
  }

  resetLog(projectId: string, runId: string, prior: LogLine[] = []): void {
    this.flush(projectId);
    this.logs.set(projectId, { runId, lines: prior.slice(-LOG_LINES_KEPT) });
  }

  cachedLog(projectId: string, runId: string): LogLine[] | null {
    const cached = this.logs.get(projectId);
    return cached?.runId === runId ? [...cached.lines] : null;
  }

  /** The cached log, after sending the lines that still waited. Every later event only holds lines that are not in it. */
  snapshotLog(projectId: string, runId: string): LogLine[] | null {
    if (this.logs.get(projectId)?.runId !== runId) return null;
    this.flush(projectId);
    return this.cachedLog(projectId, runId);
  }

  push(projectId: string, folder: string, runId: string, lines: LogLine[]): void {
    if (!lines.length) return;
    const log = this.logs.get(projectId);
    if (log?.runId === runId) {
      log.lines.push(...lines);
      if (log.lines.length > LOG_LINES_KEPT) log.lines.splice(0, log.lines.length - LOG_LINES_KEPT);
    }
    const current = this.pending.get(projectId);
    if (current && current.runId === runId) {
      current.lines.push(...lines);
      return;
    }
    if (current) this.flush(projectId);
    this.pending.set(projectId, { runId, folder, lines: [...lines], timer: setTimeout(() => this.flush(projectId), LOG_FLUSH_MS) });
  }

  flush(projectId: string): void {
    const current = this.pending.get(projectId);
    if (!current) return;
    clearTimeout(current.timer);
    this.pending.delete(projectId);
    const { folder, runId, lines } = current;
    this.serial(projectId, `deploy log of run ${runId}`, () => this.workspace.appendLog(folder, runId, lines));
    this.emit(projectId, { name: "log", data: { runId, lines } });
  }

  serial(projectId: string, what: string, work: () => Promise<unknown>): Promise<unknown> {
    const next = (this.writes.get(projectId) ?? Promise.resolve())
      .then(work)
      .catch((err: unknown) => this.log.error("deploy", `${what} could not be written: ${loggedMessage(err)}`, { error: err }));
    this.writes.set(projectId, next);
    return next;
  }

  async drained(projectId: string): Promise<void> {
    this.flush(projectId);
    await this.writes.get(projectId);
  }
}
