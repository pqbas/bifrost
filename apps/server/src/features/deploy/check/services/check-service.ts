import { cloudOfResourceType, type CloudProvider, type Deployment, type DeploySettings, type DeployStatusResponse, type Diagram, type TerraformFile } from "@bifrost/shared";
import type { DeployWorkspace } from "#server/features/deploy/domain/ports.js";
import { DEFAULT_SETTINGS } from "#server/features/deploy/domain/rules.js";
import { declaredResources } from "../domain/declared.js";
import { checkErrorOf, CloudCheckFailure } from "../domain/failures.js";
import type { CloudPlaces, CloudRecord, DeclaredResource, OwnedExpected, TrackedResource } from "../domain/model.js";
import type { CloudReader, CloudReaders, TrackedState } from "../domain/ports.js";
import { checkedClouds, issuesOf, matchOrphan, savedAfter, type CloudOutcome } from "../domain/sync.js";
import { placeOf, withOwners, type CloudRecords } from "./cloud-records.js";

const CLOUD_TIMEOUT_MS = 120_000;

export interface CheckedProject {
  name: string;
  folder: string;
  diagram: Diagram;
}

export interface CheckServiceDeps {
  readers?: CloudReaders | undefined;
  trackedState?: TrackedState | undefined;
  workspace: DeployWorkspace;
  records: CloudRecords;
  project: (projectId: string) => Promise<CheckedProject>;
  hasStartedDeploy: (projectId: string) => Promise<boolean>;
  generate: (project: CheckedProject, clouds: readonly CloudProvider[]) => TerraformFile[];
  isBusy: (projectId: string) => boolean;
  status: (projectId: string) => Promise<DeployStatusResponse>;
  emit: (projectId: string, status: DeployStatusResponse) => void;
  stamp: () => string;
  everyMs: number;
  timeoutMs?: number | undefined;
}

interface ActiveCheck {
  abort: AbortController;
  readingAndSaving: Promise<void> | null;
}

interface CheckContext {
  projectId: string;
  project: CheckedProject;
  record: CloudRecord;
  deployment: Deployment | null;
  settings: DeploySettings;
  trackedOrUnreadable: TrackedResource[] | null;
  clouds: CloudProvider[];
}

const ignoreFailure = (): undefined => undefined;

export class CheckService {
  private readonly active = new Map<string, ActiveCheck>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly clients = new Map<string, number>();
  private readonly wantedWhenFree = new Set<string>();
  private readonly paused = new Set<string>();
  private readonly endedChecks = new Map<string, number>();
  private stopping = false;

  constructor(private readonly deps: CheckServiceDeps) {}

  get enabled(): boolean {
    return this.deps.readers !== undefined && !this.stopping;
  }

  isChecking(projectId: string): boolean {
    return this.active.has(projectId);
  }

  revision(projectId: string): number {
    return this.endedChecks.get(projectId) ?? 0;
  }

  begin(projectId: string): Promise<DeployStatusResponse> | null {
    if (!this.enabled) return null;
    const current = this.active.get(projectId);
    if (current && !current.abort.signal.aborted) return null;
    if (current || this.paused.has(projectId) || this.deps.isBusy(projectId)) {
      this.wantedWhenFree.add(projectId);
      return null;
    }
    this.wantedWhenFree.delete(projectId);
    this.disarm(projectId);
    const check: ActiveCheck = { abort: new AbortController(), readingAndSaving: null };
    this.active.set(projectId, check);
    const announcement = this.deps.status(projectId);
    void this.announceThenRun(projectId, check, announcement);
    return announcement;
  }

  async cancel(projectId: string): Promise<boolean> {
    const check = this.active.get(projectId);
    if (!check) return false;
    check.abort.abort();
    await check.readingAndSaving?.catch(ignoreFailure);
    this.end(projectId, check);
    return true;
  }

  released(projectId: string, needed: boolean): void {
    if (this.wantedWhenFree.delete(projectId) || needed) void this.begin(projectId);
  }

  opened(projectId: string): void {
    this.clients.set(projectId, (this.clients.get(projectId) ?? 0) + 1);
    if (!this.enabled) return;
    void this.deps.hasStartedDeploy(projectId).then((started) => {
      if (started && this.clients.has(projectId)) void this.begin(projectId);
    }, ignoreFailure);
  }

  closed(projectId: string): void {
    const left = (this.clients.get(projectId) ?? 0) - 1;
    if (left > 0) {
      this.clients.set(projectId, left);
      return;
    }
    this.clients.delete(projectId);
    this.disarm(projectId);
  }

  async withoutChecks<T>(projectId: string, work: () => Promise<T>): Promise<T> {
    this.paused.add(projectId);
    const cancelled = await this.cancel(projectId);
    try {
      const result = await work();
      this.paused.delete(projectId);
      this.forget(projectId);
      return result;
    } catch (err) {
      this.paused.delete(projectId);
      this.released(projectId, cancelled);
      throw err;
    }
  }

  async shutdown(): Promise<void> {
    this.stopping = true;
    for (const projectId of [...this.timers.keys()]) this.disarm(projectId);
    await Promise.all([...this.active.keys()].map((projectId) => this.cancel(projectId)));
  }

  private forget(projectId: string): void {
    this.disarm(projectId);
    this.wantedWhenFree.delete(projectId);
    this.endedChecks.delete(projectId);
  }

  private async announceThenRun(projectId: string, check: ActiveCheck, announcement: Promise<DeployStatusResponse>): Promise<void> {
    const { signal } = check.abort;
    try {
      const status = await announcement;
      if (signal.aborted) return;
      this.deps.emit(projectId, status);
      const context = await this.gather(projectId);
      if (!context || signal.aborted) return;
      check.readingAndSaving = this.readAndSave(context, signal);
      await check.readingAndSaving;
    } catch {
      return;
    } finally {
      this.end(projectId, check);
    }
  }

  private end(projectId: string, check: ActiveCheck): void {
    if (this.active.get(projectId) !== check) return;
    this.active.delete(projectId);
    this.endedChecks.set(projectId, this.revision(projectId) + 1);
    if (this.stopping) return;
    this.arm(projectId);
    void this.deps.status(projectId).then((status) => this.deps.emit(projectId, status), ignoreFailure);
  }

  private arm(projectId: string): void {
    this.disarm(projectId);
    if (!this.clients.has(projectId)) return;
    const checkAgain = (): void => {
      this.timers.delete(projectId);
      void this.begin(projectId);
    };
    this.timers.set(projectId, setTimeout(checkAgain, this.deps.everyMs));
  }

  private disarm(projectId: string): void {
    clearTimeout(this.timers.get(projectId));
    this.timers.delete(projectId);
  }

  private async gather(projectId: string): Promise<CheckContext | null> {
    const { workspace, records, trackedState } = this.deps;
    const project = await this.deps.project(projectId);
    const { folder } = project;
    const [record, deployment, settings, inState] = await Promise.all([
      records.read(folder),
      workspace.readDeployment(folder),
      workspace.readSettings(folder),
      trackedState?.read(folder).catch(() => null) ?? [],
    ]);
    if (!record) return null;
    const trackedOrUnreadable = inState && withOwners(inState, deployment, record.declared);
    const clouds = checkedClouds(record, trackedOrUnreadable ?? deployment?.resources ?? []);
    return { projectId, project, record, deployment, settings: settings ?? DEFAULT_SETTINGS, trackedOrUnreadable, clouds };
  }

  private async readAndSave(context: CheckContext, signal: AbortSignal): Promise<void> {
    const { workspace } = this.deps;
    const { folder } = context.project;
    const outcomes = await Promise.all(context.clouds.map((cloud) => this.outcomeOf(cloud, context, signal)));
    if (signal.aborted) return;
    const previous = await workspace.readCloudCheck(folder);
    if (signal.aborted) return;
    await workspace.writeCloudCheck(folder, savedAfter(previous, outcomes, this.deps.stamp()));
  }

  private async outcomeOf<C extends CloudProvider>(cloud: C, context: CheckContext, cancelled: AbortSignal): Promise<CloudOutcome> {
    const limit = new AbortController();
    const timer = setTimeout(() => limit.abort(), this.deps.timeoutMs ?? CLOUD_TIMEOUT_MS);
    const place = placeOf(cloud, context);
    try {
      return await this.readCloud(cloud, place, context, AbortSignal.any([cancelled, limit.signal]));
    } catch (err) {
      return { cloud, error: checkErrorOf(cloud, limit.signal.aborted ? new CloudCheckFailure("no_answer") : err, place) };
    } finally {
      clearTimeout(timer);
    }
  }

  private async readCloud<C extends CloudProvider>(cloud: C, place: CloudPlaces[C] | null, context: CheckContext, signal: AbortSignal): Promise<CloudOutcome> {
    const { projectId, project, record, trackedOrUnreadable } = context;
    const reader: CloudReader<C> | undefined = this.deps.readers?.[cloud];
    if (!place || !reader || !trackedOrUnreadable) throw new CloudCheckFailure("check_failed");
    const ofCloud = <T extends { type: string }>(resources: readonly T[]): T[] => resources.filter((r) => cloudOfResourceType(r.type) === cloud);
    const tracked = ofCloud(trackedOrUnreadable);
    const declared = ofCloud(record.declared);
    const findings = await reader.check({ projectId, projectName: project.name, folder: project.folder, place, tracked, declared }, signal);
    const lists = findings.orphans.length ? await this.expectedLists(reader, place, context) : [];
    const orphans = findings.orphans.map((orphan) => ({ orphan, match: matchOrphan(orphan, lists) }));
    return {
      cloud,
      error: null,
      tracked: tracked.map(({ address, type, nodeIds }) => ({ address, type, nodeIds })),
      issues: issuesOf(cloud, findings, tracked, declared, orphans),
    };
  }

  private async expectedLists<C extends CloudProvider>(reader: CloudReader<C>, place: CloudPlaces[C], { project, clouds }: CheckContext): Promise<OwnedExpected[][]> {
    const { workspace, records, generate } = this.deps;
    const listOf = (files: readonly TerraformFile[], declared: readonly DeclaredResource[]): OwnedExpected[] => {
      const owners = new Map(declared.map((r) => [r.address, r.nodeIds]));
      return reader.expected(files, place).map((e) => ({ ...e, nodeIds: owners.get(e.address) ?? [] }));
    };
    const files = generate(project, clouds);
    const runsNewestFirst = await workspace.listRuns(project.folder);
    const ofRuns = await Promise.all(
      runsNewestFirst.map(async (run) => listOf(await workspace.readRunFiles(project.folder, run.id), await records.declaredOf(project.folder, run))),
    );
    return [listOf(files, declaredResources(files, project.diagram)), ...ofRuns];
  }
}
