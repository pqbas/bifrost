import type { AwsIdentity, DeployKind, DeployLogEvent, DeployRun, DeploySettings, DeployStatusResponse, LogLine } from "@bifrost/shared";
import { openEventStream, type EventStream } from "../http";
import {
  approveRun,
  cancelRun,
  deployEventsUrl,
  discardRun,
  fetchDeployStatus,
  fetchIdentity,
  fetchProfiles,
  fetchRunLog,
  fetchRuns,
  saveSettings,
  startRun,
} from "./api";

const LOG_MAX = 5000;

export type IdentityState =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "ready"; identity: AwsIdentity; key: string }
  | { state: "error"; message: string };

export type PastRun = { runId: string; state: "loading" } | { runId: string; state: "ready"; lines: LogLine[] } | { runId: string; state: "error"; message: string };

export interface DeploySnapshot {
  status: DeployStatusResponse | null;
  log: { runId: string; lines: LogLine[] };
  error: string | null;
  pending: boolean;
  profiles: string[];
  identity: IdentityState;
  history: DeployRun[];
  past: PastRun | null;
}

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));
const settingsKey = (s: DeployStatusResponse | null): string => (s ? `${s.settings.profile}@${s.settings.region}` : "");

export class DeployStore {
  private snapshot: DeploySnapshot = {
    status: null,
    log: { runId: "", lines: [] },
    error: null,
    pending: false,
    profiles: [],
    identity: { state: "idle" },
    history: [],
    past: null,
  };
  private readonly listeners = new Set<() => void>();
  private source: EventStream | null = null;
  private lastRunState = "";

  constructor(private readonly projectId: string) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    if (this.listeners.size === 1) this.connect();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) this.disconnect();
    };
  };

  readonly getSnapshot = (): DeploySnapshot => this.snapshot;

  start(kind: DeployKind, account: string, onStarted?: () => void, confirm?: string): void {
    void this.act(async () => {
      await startRun(this.projectId, kind, account, confirm);
      this.set({ past: null });
      onStarted?.();
      await this.refresh();
    });
  }

  approve(runId: string): void {
    void this.act(async () => {
      await approveRun(this.projectId, runId);
      await this.refresh();
    });
  }

  cancel(runId: string): void {
    void this.act(async () => {
      await cancelRun(this.projectId, runId);
      await this.refresh();
    });
  }

  discard(runId: string): void {
    void this.act(async () => {
      await discardRun(this.projectId, runId);
      await this.refresh();
    });
  }

  updateSettings(settings: DeploySettings): void {
    const recheck = this.snapshot.identity.state !== "idle";
    void this.act(async () => {
      this.applyStatus(await saveSettings(this.projectId, settings));
      if (recheck && this.snapshot.identity.state === "idle") this.checkIdentity();
    });
  }

  checkIdentity(): void {
    const key = settingsKey(this.snapshot.status);
    this.set({ identity: { state: "loading" } });
    fetchIdentity(this.projectId).then(
      (identity) => this.set({ identity: { state: "ready", identity, key } }),
      (err: unknown) => this.set({ identity: { state: "error", message: message(err) } }),
    );
  }

  openPast(runId: string): void {
    this.set({ past: { runId, state: "loading" } });
    fetchRunLog(this.projectId, runId).then(
      (r) => this.snapshot.past?.runId === runId && this.set({ past: { runId, state: "ready", lines: r.lines } }),
      (err: unknown) => this.snapshot.past?.runId === runId && this.set({ past: { runId, state: "error", message: message(err) } }),
    );
  }

  closePast(): void {
    this.set({ past: null });
  }

  clearError(): void {
    this.set({ error: null });
  }

  private connect(): void {
    void this.refresh().catch(() => undefined);
    void fetchProfiles(this.projectId).then((r) => this.set({ profiles: r.profiles }), () => undefined);
    this.source = openEventStream(deployEventsUrl(this.projectId), {
      on: {
        status: (raw) => this.applyStatus(JSON.parse(raw) as DeployStatusResponse),
        log: (raw) => this.applyLog(JSON.parse(raw) as DeployLogEvent),
      },
    });
  }

  private disconnect(): void {
    this.source?.close();
    this.source = null;
  }

  private applyStatus(status: DeployStatusResponse): void {
    const identity = this.snapshot.identity.state === "ready" && this.snapshot.identity.key !== settingsKey(status) ? { state: "idle" as const } : this.snapshot.identity;
    this.set({ status, identity });
    const runState = status.run ? `${status.run.id}:${status.run.status}` : "";
    if (runState !== this.lastRunState) {
      this.lastRunState = runState;
      void this.loadHistory();
    }
  }

  private async loadHistory(): Promise<void> {
    const { runs } = await fetchRuns(this.projectId).catch(() => ({ runs: this.snapshot.history }));
    this.set({ history: runs });
  }

  private applyLog(event: DeployLogEvent): void {
    const prev = this.snapshot.log;
    const log =
      event.reset || prev.runId !== event.runId
        ? { runId: event.runId, lines: event.lines.slice(-LOG_MAX) }
        : { runId: event.runId, lines: [...prev.lines, ...event.lines].slice(-LOG_MAX) };
    this.set({ log });
  }

  private async refresh(): Promise<void> {
    this.applyStatus(await fetchDeployStatus(this.projectId));
  }

  private async act(work: () => Promise<unknown>): Promise<void> {
    this.set({ pending: true, error: null });
    try {
      await work();
    } catch (err) {
      this.set({ error: message(err) });
    } finally {
      this.set({ pending: false });
    }
  }

  private set(patch: Partial<DeploySnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) listener();
  }
}

const stores = new Map<string, DeployStore>();

export function deployStoreFor(projectId: string): DeployStore {
  let store = stores.get(projectId);
  if (!store) {
    store = new DeployStore(projectId);
    stores.set(projectId, store);
  }
  return store;
}
