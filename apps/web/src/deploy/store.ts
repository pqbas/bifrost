import { CLOUD_IDS, type AwsIdentity, type CloudProvider, type DeployKind, type DeployLogEvent, type DeployRun, type DeploySettings, type DeployStartRequest, type DeployStatusResponse, type GcpBillingResponse, type GcpIdentity, type GcpProject, type LogLine } from "@bifrost/shared";
import { openEventStream, type EventStream } from "../http";
import { clearNotice, noticeId, showNotice, type NoticeAction, type NoticeMessage } from "../notices/store";
import {
  approveRun,
  cancelRun,
  checkCloud,
  deployEventsUrl,
  discardRun,
  fetchDeployStatus,
  fetchGcpBilling,
  fetchGcpProjects,
  fetchProfiles,
  fetchRunLog,
  fetchRuns,
  saveSettings,
  startRun,
} from "./api";
import { TARGET_CLOUDS } from "./clouds";
import { FETCH_IDENTITY } from "./identities";

const LOG_MAX = 5000;

/** Who is signed in to a cloud. `key` is the target it was checked for, so it stops counting when the target changes. */
export type IdentityState<T> =
  | { state: "idle" }
  | { state: "loading"; key: string }
  | { state: "ready"; key: string; identity: T }
  | { state: "error"; key: string; message: string };

export interface Identities {
  aws: IdentityState<AwsIdentity>;
  gcp: IdentityState<GcpIdentity>;
}

export type IdentityOf<C extends CloudProvider> = Extract<Identities[C], { state: "ready" }>["identity"];

export type PastRun = { runId: string; state: "loading" } | { runId: string; state: "ready"; lines: LogLine[] } | { runId: string; state: "error"; message: string };

export interface DeploySnapshot {
  status: DeployStatusResponse | null;
  log: { runId: string; lines: LogLine[] };
  error: string | null;
  pending: boolean;
  profiles: string[];
  identities: Identities;
  /** Projects that the person can pick. Empty also when they could not be listed: typing one still works. */
  gcpProjects: GcpProject[];
  gcpBilling: GcpBillingResponse | null;
  history: DeployRun[];
  past: PastRun | null;
}

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

function currentIdentities(identities: Identities, settings: DeploySettings): Identities {
  const stale = CLOUD_IDS.filter((cloud) => {
    const identity = identities[cloud];
    return identity.state !== "idle" && identity.key !== TARGET_CLOUDS[cloud].key(settings);
  });
  return { ...identities, ...Object.fromEntries(stale.map((cloud) => [cloud, { state: "idle" }])) };
}

export class DeployStore {
  private snapshot: DeploySnapshot = {
    status: null,
    log: { runId: "", lines: [] },
    error: null,
    pending: false,
    profiles: [],
    identities: { aws: { state: "idle" }, gcp: { state: "idle" } },
    gcpProjects: [],
    gcpBilling: null,
    history: [],
    past: null,
  };
  private readonly listeners = new Set<() => void>();
  private source: EventStream | null = null;
  private lastRunState = "";
  private statusRequest = 0;
  private statusesReceived = 0;
  private profilesRequest = 0;
  private historyRequest = 0;
  private billingRequest = 0;
  private billedProject: string | null = null;
  private confirming: { kind: DeployKind; verified: readonly CloudProvider[] } | null = null;

  constructor(readonly projectId: string) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    if (this.listeners.size === 1) this.connect();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) this.disconnect();
    };
  };

  readonly getSnapshot = (): DeploySnapshot => this.snapshot;

  start(request: DeployStartRequest, onStarted?: () => void): void {
    void this.act(async () => {
      await startRun(this.projectId, request);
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

  check(): void {
    void this.act(async () => this.applyStatus(await checkCloud(this.projectId)));
  }

  updateSettings(settings: DeploySettings): Promise<void> {
    const checked = CLOUD_IDS.filter((cloud) => this.snapshot.identities[cloud].state !== "idle");
    return this.act(async () => {
      this.applyStatus(await saveSettings(this.projectId, settings));
      for (const cloud of checked) if (this.snapshot.identities[cloud].state === "idle") this.checkIdentity(cloud);
    });
  }

  openConfirmation(kind: DeployKind): void {
    this.confirming = { kind, verified: [] };
    this.verifyTargets();
  }

  closeConfirmation(): void {
    this.confirming = null;
    this.checkBilling(null);
  }

  verify(cloud: CloudProvider): void {
    this.checkIdentity(cloud);
    TARGET_CLOUDS[cloud].loadChoices?.(this);
  }

  /** Asks who is signed in to a cloud. Only for the targets of the run being confirmed. */
  private checkIdentity<C extends CloudProvider>(cloud: C): void {
    const settings = this.snapshot.status?.settings;
    if (!settings) return;
    const key = TARGET_CLOUDS[cloud].key(settings);
    const settle = (next: IdentityState<IdentityOf<C>>): void => {
      const current = this.snapshot.identities[cloud];
      if (current.state === "loading" && current.key === key) this.set({ identities: { ...this.snapshot.identities, [cloud]: next } });
    };
    this.set({ identities: { ...this.snapshot.identities, [cloud]: { state: "loading", key } } });
    FETCH_IDENTITY[cloud](this.projectId).then(
      (identity) => settle({ state: "ready", key, identity }),
      (err: unknown) => settle({ state: "error", key, message: message(err) }),
    );
  }

  private verifyTargets(): void {
    const { confirming } = this;
    const targets = this.snapshot.status?.targets;
    if (!confirming || !targets) return;
    const current = targets[confirming.kind];
    this.confirming = { ...confirming, verified: current };
    for (const cloud of current) if (!confirming.verified.includes(cloud)) this.verify(cloud);
    const settings = this.snapshot.status?.settings;
    const billed = settings && confirming.kind === "deploy" ? current.map((cloud) => TARGET_CLOUDS[cloud].billedProject?.(settings)).find(Boolean) : null;
    this.checkBilling(billed ?? null);
  }

  private checkBilling(project: string | null): void {
    if (project === this.billedProject) return;
    this.billedProject = project;
    const request = ++this.billingRequest;
    if (this.snapshot.gcpBilling) this.set({ gcpBilling: null });
    if (project === null) return;
    fetchGcpBilling(this.projectId).then(
      (answer) => {
        if (request === this.billingRequest && answer.project === project) this.set({ gcpBilling: answer });
      },
      () => undefined,
    );
  }

  loadGcpProjects(): void {
    // The identity check of the same section already reports why Google can't be reached.
    fetchGcpProjects(this.projectId).then(
      ({ projects }) => this.set({ gcpProjects: projects }),
      () => undefined,
    );
  }

  /** The clouds that a run touches change with the diagram. */
  reload(): void {
    const request = ++this.statusRequest;
    const receivedBefore = this.statusesReceived;
    fetchDeployStatus(this.projectId).then(
      (status) => {
        if (request === this.statusRequest) this.applyStatus(status);
      },
      () => {
        if (request !== this.statusRequest || receivedBefore !== this.statusesReceived) return;
        this.fail("deploy-status", "Deploy status may be out of date.", () => this.reload());
      },
    );
  }

  private loadProfiles(): void {
    const request = ++this.profilesRequest;
    fetchProfiles(this.projectId).then(
      ({ profiles }) => {
        if (request !== this.profilesRequest) return;
        this.set({ profiles });
        this.recovered("aws-profiles");
      },
      () => {
        if (request === this.profilesRequest) this.fail("aws-profiles", "Couldn't load your AWS profiles.", () => this.loadProfiles());
      },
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
    this.lastRunState = "";
    this.reload();
    this.loadProfiles();
    this.source = openEventStream(deployEventsUrl(this.projectId), {
      name: "deploy",
      on: {
        status: (raw) => this.applyStatus(JSON.parse(raw) as DeployStatusResponse),
        log: (raw) => this.applyLog(JSON.parse(raw) as DeployLogEvent),
      },
    });
  }

  private disconnect(): void {
    this.source?.close();
    this.source = null;
    this.ignorePendingAnswers();
    this.closeConfirmation();
  }

  private ignorePendingAnswers(): void {
    this.statusRequest++;
    this.profilesRequest++;
    this.historyRequest++;
  }

  private applyStatus(status: DeployStatusResponse): void {
    this.statusesReceived++;
    this.recovered("deploy-status");
    this.set({ status, identities: currentIdentities(this.snapshot.identities, status.settings) });
    this.verifyTargets();
    const runState = status.run ? `${status.run.id}:${status.run.status}` : "";
    if (runState !== this.lastRunState) {
      this.lastRunState = runState;
      this.loadHistory();
    }
  }

  private loadHistory(): void {
    const request = ++this.historyRequest;
    fetchRuns(this.projectId).then(
      ({ runs }) => {
        if (request !== this.historyRequest) return;
        this.set({ history: runs });
        this.recovered("run-history");
      },
      () => {
        if (request === this.historyRequest) this.fail("run-history", "Couldn't load the run history.", () => this.loadHistory());
      },
    );
  }

  private fail(action: NoticeAction, message: NoticeMessage, retry: () => void): void {
    if (this.listeners.size === 0) return;
    showNotice({ id: noticeId(action, this.projectId), projectId: this.projectId, message, retry });
  }

  private recovered(action: NoticeAction): void {
    clearNotice(noticeId(action, this.projectId));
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
