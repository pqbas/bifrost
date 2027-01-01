import { randomBytes } from "node:crypto";
import {
  CLOUD_IDS,
  cloudsOfDiagram,
  cloudsOfResources,
  externalServiceClouds,
  runTargets,
  type AwsIdentity,
  type CloudProvider,
  type DeployedResource,
  type DeployKind,
  type DeployLogEvent,
  type DeployRun,
  type DeploySettings,
  type DeployStatusResponse,
  type DeploySync,
  type Deployment,
  type GcpBillingResponse,
  type GcpIdentity,
  type GcpProjectsResponse,
  type LogLevel,
  type LogLine,
  type ProjectLastRunResponse,
  type ProjectStack,
  type ProjectSync,
  type TerraformFile,
  type UpdateDeploySettingsRequest,
} from "@bifrost/shared";
import type { ServerLog } from "#server/log/server-log.js";
import { Conflict, InvalidInput, InvalidState, NotFound } from "#server/shared/errors.js";
import { ProjectLocks } from "#server/shared/project-locks.js";
import type { UnitOfWork } from "#server/shared/uow.js";
import { newDiagram, newDiagramIfMissing, type Diagram } from "#server/shared/diagram.js";
import { regenerateArtifacts } from "#server/features/artifacts/services/regenerate.js";
import { generateTerraform } from "#server/features/terraform/domain/generate.js";
import type { CodeLayout } from "#server/features/terraform/domain/model.js";
import { checkedAgain, closed, discarded } from "../adoption/domain/adoption.js";
import type { OwnershipReaders } from "../adoption/domain/ports.js";
import { OwnershipProof } from "../adoption/services/ownership-proof.js";
import { declaredResources } from "../check/domain/declared.js";
import type { CloudReaders, RecordedState, TrackedState } from "../check/domain/ports.js";
import { deploySync, projectSync } from "../check/domain/sync.js";
import { CheckService } from "../check/services/check-service.js";
import { CloudRecords } from "../check/services/cloud-records.js";
import { indexAddresses } from "../domain/addresses.js";
import { closeOpenSteps, INTERRUPTED, stepsFor, withStep } from "../domain/pipeline.js";
import type { DeployWorkspace, KeyTarget, RunHistory, StoredRun, TerraformRunner } from "../domain/ports.js";
import type { Confirmation } from "../domain/cloud-rules.js";
import { CLOUD_RULES } from "../domain/clouds.js";
import { hasResources } from "../domain/deployment.js";
import { googleErrors } from "../google/domain/errors.js";
import { googleAccounts } from "../google/services/google-deploy.js";
import { externalServices, keyLabelOf, keyRefOf, missingKeyMessage, type ServiceKeyStore } from "#server/features/service-keys/domain/model.js";
import { nameNodes } from "#server/features/terraform/domain/names.js";
import { secretOutput } from "#server/blocks/external-service/terraform.js";
import {
  DEFAULT_SETTINGS,
  LOG_LINES_KEPT,
  RUNS_KEPT,
  ensureAwaitingReview,
  ensureDeployable,
  ensureTargetsConfirmed,
  isActive,
  newRunId,
} from "../domain/rules.js";
import { projectStack, runsToKeep } from "../domain/stack.js";
import type { RunTarget } from "./deploy-cloud.js";
import { deployClouds, type DeployClouds, type DeployCloudsDeps } from "./deploy-clouds.js";
import { recordedResources } from "./recorded-resources.js";
import { RunFeed, type DeployListener } from "./run-feed.js";
import type { Operation } from "./operation.js";
import { RunPipeline } from "./run-pipeline.js";

export type { DeployEvent, DeployListener } from "./run-feed.js";

export type GenerateFiles = (
  diagram: Diagram,
  projectName: string,
  code: CodeLayout | undefined,
  clouds: readonly CloudProvider[],
  trackedTypes: readonly string[],
  projectId?: string,
) => TerraformFile[];

export interface DeployServiceDeps extends DeployCloudsDeps {
  uow: UnitOfWork;
  workspace: DeployWorkspace;
  runner: TerraformRunner;
  keys?: ServiceKeyStore;
  locks?: ProjectLocks;
  simulated?: boolean;
  cloudReaders?: CloudReaders;
  trackedState?: TrackedState;
  recordedState?: RecordedState;
  ownership?: OwnershipReaders;
  adoptionTimeoutMs?: number;
  checkSeconds?: number;
  checkTimeoutMs?: number;
  generate?: GenerateFiles;
  now?: () => Date;
  randomId?: () => string;
  log?: ServerLog;
}

interface Snapshot {
  files: TerraformFile[];
  diagram: Diagram;
  targets: CloudProvider[];
}

interface StackReads {
  history: RunHistory;
  resources: number;
}

const STATUS_THROTTLE_MS = 60;
const CHECK_SECONDS = 300;
const CHECK_WAITS_FOR_RUN = "A run is in progress. The cloud will be checked when it ends.";

const toPublic = ({ index: _index, keys: _keys, sqlPasswords: _sqlPasswords, declared: _declared, stepsFilledIn: _stepsFilledIn, ...run }: StoredRun): DeployRun => run;
const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export class DeployService {
  private readonly locks: ProjectLocks;
  private readonly operations = new Map<string, { op: Operation; done: Promise<void> }>();
  private readonly runs = new Map<string, StoredRun>();
  private readonly statusTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly feed: RunFeed;
  private readonly now: () => Date;
  private readonly randomId: () => string;
  private readonly generate: GenerateFiles;
  private readonly steps: RunPipeline;
  private readonly clouds: DeployClouds;
  private readonly records: CloudRecords;
  private readonly checks: CheckService;
  private readonly proof: OwnershipProof | null;

  constructor(private readonly deps: DeployServiceDeps) {
    this.feed = new RunFeed(deps.workspace, deps.log);
    this.locks = deps.locks ?? new ProjectLocks();
    this.now = deps.now ?? (() => new Date());
    this.randomId = deps.randomId ?? (() => randomBytes(3).toString("hex"));
    this.generate = deps.generate ?? ((diagram, projectName, code, clouds, trackedTypes, projectId) =>
      generateTerraform(diagram, { projectName, clouds, trackedTypes, ...(code ? { code } : {}), ...(projectId ? { projectId } : {}) }).files);
    this.records = new CloudRecords(deps.workspace, deps.trackedState);
    this.checks = this.createChecks();
    this.clouds = deployClouds(deps);
    this.proof = this.createProof();
    this.steps = new RunPipeline({
      runner: deps.runner,
      workspace: deps.workspace,
      clouds: this.clouds,
      keys: deps.keys,
      proof: this.proof,
      patch: (op, patch) => this.patch(op, patch),
      say: (op, level, text) => this.say(op, level, text),
      push: (op, lines) => this.push(op, lines),
      touch: (op) => this.touch(op),
      stamp: () => this.stamp(),
      recordForChecks: {
        accountKnown: (op) => this.records.accountKnown(op.folder, op.run),
        applyReached: (op) => this.records.applyReached(op.folder, op.run),
        destroyed: (op) => this.records.destroyed(op.folder),
      },
    });
  }

  async status(projectId: string): Promise<DeployStatusResponse> {
    return this.statusOf(projectId, await this.folderOf(projectId));
  }

  /** `onCaptured` runs at the exact moment of the returned lines. What the feed sends after it is not in them. */
  async log(projectId: string, onCaptured: () => void = () => undefined): Promise<DeployLogEvent | null> {
    const folder = await this.folderOf(projectId);
    for (;;) {
      const run = await this.latest(projectId, folder);
      if (!run) return null;
      const cached = this.feed.snapshotLog(projectId, run.id);
      if (cached) {
        onCaptured();
        return { runId: run.id, lines: cached };
      }
      const stored = await this.deps.workspace.readLog(folder, run.id);
      // The run or its log may have started during the read, so the file could miss lines.
      if (this.currentRun(projectId)?.id !== run.id || this.feed.cachedLog(projectId, run.id)) continue;
      onCaptured();
      return { runId: run.id, lines: stored.slice(-LOG_LINES_KEPT) };
    }
  }

  async runHistory(projectId: string): Promise<DeployRun[]> {
    const folder = await this.folderOf(projectId);
    const latest = await this.latest(projectId, folder);
    const stored = await this.deps.workspace.listRuns(folder);
    return stored.map((r) => (r.id === latest?.id ? latest : r)).map(toPublic);
  }

  async runLog(projectId: string, runId: string): Promise<DeployLogEvent> {
    const folder = await this.folderOf(projectId);
    if (!(await this.deps.workspace.listRuns(folder)).some((r) => r.id === runId)) throw new NotFound(`run ${runId}`);
    return { runId, lines: await this.linesOf(projectId, folder, runId) };
  }

  async updateSettings(projectId: string, update: UpdateDeploySettingsRequest): Promise<DeployStatusResponse> {
    const folder = await this.folderOf(projectId);
    await this.settled(projectId);
    const cancelled = await this.checks.cancel(projectId);
    try {
      await this.writeSettings(projectId, folder, update);
    } finally {
      this.checks.released(projectId, cancelled);
    }
    const status = await this.statusOf(projectId, folder);
    this.feed.emit(projectId, { name: "status", data: status });
    return status;
  }

  private async writeSettings(projectId: string, folder: string, update: UpdateDeploySettingsRequest): Promise<void> {
    if (this.isBusy(projectId)) throw new Conflict("An operation is in progress. Wait for it to finish before changing the settings.");
    const { gcp = (await this.settingsOf(folder)).gcp, ...aws } = update;
    const settings: DeploySettings = { ...aws, gcp };
    const deployment = await this.deps.workspace.readDeployment(folder);
    for (const cloud of CLOUD_IDS) CLOUD_RULES[cloud].ensureTargetCanChange(deployment, settings);
    await this.deps.workspace.writeSettings(folder, settings);
  }

  async check(projectId: string): Promise<{ started: boolean; status: DeployStatusResponse }> {
    const folder = await this.folderOf(projectId);
    await this.settled(projectId);
    const started = (await this.records.read(folder)) !== null;
    if (this.isBusy(projectId)) throw new Conflict(CHECK_WAITS_FOR_RUN, "run_in_progress");
    const announcement = started ? this.checks.begin(projectId) : null;
    return { started, status: await (announcement ?? this.statusOf(projectId, folder)) };
  }

  async syncOf({ id, folder }: { id: string; folder: string }, diagram: Diagram): Promise<ProjectSync> {
    const deployment = await this.deps.workspace.readDeployment(folder);
    return projectSync(await this.savedSync(id, folder, diagram, deployment?.resources ?? []));
  }

  async stackOf({ id, folder }: { id: string; folder: string }, diagram: Diagram): Promise<ProjectStack> {
    const before = await this.latest(id, folder);
    const reads = await this.stackReads(folder, this.deps.workspace.readDeployment(folder));
    return this.movedOn(id, before) ? this.stackOf({ id, folder }, diagram) : this.stackNow(id, reads, diagram);
  }

  async lastRunOf({ id, folder }: { id: string; folder: string }): Promise<ProjectLastRunResponse | null> {
    const run = await this.latest(id, folder);
    return run && { kind: run.kind, status: run.status, at: run.finishedAt ?? run.updatedAt };
  }

  withoutChecks<T>(projectId: string, work: () => Promise<T>): Promise<T> {
    return this.checks.withoutChecks(projectId, work);
  }

  async profiles(): Promise<string[]> {
    return this.deps.aws.profiles();
  }

  async identity(projectId: string): Promise<AwsIdentity> {
    const folder = await this.folderOf(projectId);
    return this.deps.aws.identity(await this.settingsOf(folder));
  }

  async googleProjects(projectId: string): Promise<GcpProjectsResponse> {
    await this.folderOf(projectId);
    return googleAccounts(this.deps).projects();
  }

  async googleIdentity(projectId: string): Promise<GcpIdentity> {
    return googleAccounts(this.deps).identity((await this.settingsOf(await this.folderOf(projectId))).gcp);
  }

  async googleBilling(projectId: string, signal: AbortSignal): Promise<GcpBillingResponse> {
    const { gcp } = await this.settingsOf(await this.folderOf(projectId));
    if (!gcp) throw googleErrors.targetMissing();
    return { project: gcp.project, billing: (await googleAccounts(this.deps).billing?.(gcp.project, signal)) ?? "unchecked" };
  }

  /** Clouds where the project has blocks or resources. Empty when it has neither. */
  async cloudsInUse(projectId: string): Promise<CloudProvider[]> {
    const folder = await this.folderOf(projectId);
    const [diagram, deployment] = await Promise.all([this.diagramOf(projectId), this.deps.workspace.readDeployment(folder)]);
    return [...new Set([...cloudsOfDiagram(diagram), ...cloudsOfResources(deployment?.resources ?? [])])];
  }

  /** Every check comes before the run exists, so a refused start leaves no trace. */
  async start(projectId: string, kind: DeployKind, confirmedAccount?: string, confirmedGcp?: GcpIdentity): Promise<DeployRun> {
    return this.lockedUntilRunEnds(projectId, async () => {
      const folder = await this.folderOf(projectId);
      const settings = await this.settingsOf(folder);
      const deployment = await this.deps.workspace.readDeployment(folder);
      if (kind === "destroy" && !hasResources(deployment)) throw new InvalidInput("There are no deployed resources to destroy.");
      const confirmation: Confirmation = { account: confirmedAccount, gcp: confirmedGcp };
      const { files, diagram, targets } = await this.snapshot(projectId, kind, deployment?.resources ?? [], confirmation);
      const keys = kind === "deploy" ? await this.keyTargets(projectId, diagram) : [];
      const cloudWork: Pick<StoredRun, "sqlPasswords"> = kind === "deploy" ? Object.assign({}, ...CLOUD_IDS.map((cloud) => this.clouds[cloud].runWork?.(diagram))) : {};
      let target: RunTarget = { profile: "", region: "", gcp: null };
      for (const cloud of targets) target = { ...target, ...(await this.clouds[cloud].startRun(settings, { confirmation, deployment })) };

      const previous = await this.latest(projectId, folder);
      if (previous?.status === "review") await this.save(projectId, folder, this.discarded(previous));

      const id = newRunId(this.now(), this.randomId());
      const dir = await this.deps.workspace.createRun(folder, id, files);
      const at = this.stamp();
      const run: StoredRun = {
        id,
        kind,
        status: "running",
        steps: stepsFor(kind, settings.reviewPlan, keys.length > 0 || Object.keys(cloudWork).length > 0),
        createdAt: at,
        updatedAt: at,
        finishedAt: null,
        profile: target.profile,
        region: target.region,
        account: "",
        arn: "",
        clouds: targets,
        gcp: target.gcp,
        plan: null,
        diagnostics: [],
        outputs: [],
        error: null,
        cancelRequested: false,
        adoption: null,
        index: indexAddresses(files),
        declared: declaredResources(files, diagram),
        ...(keys.length ? { keys } : {}),
        ...cloudWork,
      };
      this.feed.resetLog(projectId, id);
      if (kind === "deploy") await this.records.deployCreated(folder, run);
      await this.save(projectId, folder, run);
      this.launch(this.operation(projectId, folder, run, dir), (op) => this.steps.run(op, { confirmation, deployment, fileCount: files.length }));
      return toPublic(run);
    });
  }

  async approve(projectId: string, runId: string): Promise<DeployRun> {
    return this.lockedUntilRunEnds(projectId, async () => {
      const folder = await this.folderOf(projectId);
      const waiting = ensureAwaitingReview(await this.latest(projectId, folder), runId);
      const settings = await this.settingsOf(folder);
      for (const cloud of waiting.clouds) await this.clouds[cloud].recheck(waiting, settings);
      const at = this.stamp();
      const steps = withStep(waiting.steps, "review", "succeeded", at);
      const approved: StoredRun = { ...waiting, status: "running", steps, updatedAt: at };
      const run: StoredRun = waiting.adoption ? { ...approved, steps: withStep(steps, "apply", "running", at), adoption: checkedAgain(waiting.adoption) } : approved;
      this.feed.resetLog(projectId, runId, await this.linesOf(projectId, folder, runId));
      await this.save(projectId, folder, run);
      const op = this.operation(projectId, folder, run, this.deps.workspace.runDir(folder, runId));
      this.launch(op, async (o) => {
        o.step = "review";
        this.say(o, "note", "Bifrost: plan approved, applying.");
        await (o.run.adoption ? this.steps.resumeAdoption(o) : this.steps.applyAndRead(o));
      });
      return toPublic(run);
    });
  }

  async cancel(projectId: string, runId: string): Promise<DeployRun> {
    const folder = await this.folderOf(projectId);
    await this.settled(projectId);
    const current = this.operations.get(projectId)?.op;
    if (current && current.run.id === runId) {
      if (!current.run.cancelRequested) {
        current.run = { ...current.run, cancelRequested: true, updatedAt: this.stamp() };
        this.say(current, "warn", "Bifrost: cancellation requested, waiting for Terraform to stop safely…");
        await this.save(projectId, folder, current.run);
        current.abort.abort();
      }
      return toPublic(current.run);
    }
    return this.discard(projectId, runId);
  }

  async discard(projectId: string, runId: string): Promise<DeployRun> {
    const folder = await this.folderOf(projectId);
    await this.settled(projectId);
    const run = await this.latest(projectId, folder);
    if (!run || run.id !== runId) throw new NotFound(`run ${runId}`);
    if (isActive(run)) throw new Conflict("The operation is still in progress. Cancel it first.");
    if (run.status !== "review") return toPublic(run);
    const discarded = this.discarded(run);
    await this.save(projectId, folder, discarded);
    return toPublic(discarded);
  }

  subscribe(projectId: string, listener: DeployListener): () => void {
    return this.feed.subscribe(projectId, listener);
  }

  open(projectId: string, listener: DeployListener): () => void {
    const unsubscribe = this.subscribe(projectId, listener);
    this.checks.opened(projectId);
    return () => {
      unsubscribe();
      this.checks.closed(projectId);
    };
  }

  isBusy(projectId: string): boolean {
    return this.locks.holds(projectId, "deploy");
  }

  /** Some project has a Terraform operation running, so the server must not stop now. */
  isAnyBusy(): boolean {
    return this.locks.holdsAny("deploy");
  }

  async idle(projectId: string): Promise<void> {
    await this.operations.get(projectId)?.done;
  }

  async shutdown(): Promise<void> {
    const running = [...this.operations.values()];
    for (const { op } of running) op.abort.abort();
    await Promise.allSettled([this.checks.shutdown(), ...running.map((r) => r.done)]);
  }

  private discarded(run: StoredRun): StoredRun {
    const at = this.stamp();
    return { ...run, status: "discarded", finishedAt: at, updatedAt: at, steps: closeOpenSteps(run.steps, "cancelled", at), adoption: discarded(run.adoption) };
  }

  private operation(projectId: string, folder: string, run: StoredRun, dir: string): Operation {
    return { projectId, folder, run, dir, abort: new AbortController(), step: "prepare", firstError: null, errorOutsideDiagnostics: null, errorsOutsideDiagnostics: [], diagnosticsFrom: 0 };
  }

  /** A run shows its final status before its last writes end. Waits for them, so what follows doesn't find the project locked. */
  private async settled(projectId: string): Promise<void> {
    const current = this.operations.get(projectId);
    if (current && !isActive(current.op.run)) await current.done;
  }

  private async lockedUntilRunEnds<T>(projectId: string, startRun: () => Promise<T>): Promise<T> {
    await this.settled(projectId);
    let cancelled = false;
    let holdsLock = false;
    try {
      while (this.checks.isChecking(projectId)) cancelled = (await this.checks.cancel(projectId)) || cancelled;
      this.locks.acquire(projectId, "deploy");
      holdsLock = true;
      return await startRun();
    } catch (err) {
      if (holdsLock) this.locks.release(projectId, "deploy");
      this.checks.released(projectId, cancelled);
      throw err;
    }
  }

  private createProof(): OwnershipProof | null {
    const { cloudReaders: readers, trackedState, ownership, workspace, adoptionTimeoutMs: timeoutMs } = this.deps;
    return readers && trackedState && ownership ? new OwnershipProof({ readers, trackedState, ownership, workspace, timeoutMs }) : null;
  }

  private createChecks(): CheckService {
    const { deps } = this;
    return new CheckService({
      readers: deps.cloudReaders,
      trackedState: deps.trackedState,
      workspace: deps.workspace,
      records: this.records,
      project: (projectId) =>
        deps.uow.run(async (tx) => {
          const { name, folder } = await tx.projects.get(projectId);
          return { name, folder, diagram: await tx.diagrams.get(projectId).catch(newDiagram) };
        }),
      hasStartedDeploy: async (projectId) => (await this.records.read(await this.folderOf(projectId))) !== null,
      generate: ({ diagram, name }, clouds) => this.generate(diagram, name, undefined, clouds, []),
      isBusy: (projectId) => this.isBusy(projectId),
      status: (projectId) => this.status(projectId),
      emit: (projectId, data) => this.feed.emit(projectId, { name: "status", data }),
      stamp: () => this.stamp(),
      everyMs: (deps.checkSeconds ?? CHECK_SECONDS) * 1000,
      timeoutMs: deps.checkTimeoutMs,
    });
  }

  private launch(op: Operation, work: (op: Operation) => Promise<void>): void {
    const done = work(op)
      .catch(async (err: unknown) => {
        await this.steps.end(op, "failed", `Unexpected error: ${errorText(err)}`);
      })
      .finally(async () => {
        await this.feed.drained(op.projectId);
        await this.pruneRuns(op).catch(() => undefined);
        this.operations.delete(op.projectId);
        this.locks.release(op.projectId, "deploy");
        this.checks.released(op.projectId, op.run.status !== "review");
        this.feed.emit(op.projectId, { name: "status", data: await this.statusOf(op.projectId, op.folder) });
      });
    this.operations.set(op.projectId, { op, done });
  }

  private async pruneRuns({ folder, run }: Operation): Promise<void> {
    const { workspace } = this.deps;
    await workspace.pruneRuns(folder, RUNS_KEPT, runsToKeep(await workspace.readHistory(folder), run));
  }

  private say(op: Operation, level: LogLevel, text: string): void {
    this.push(op, [{ step: op.step, text, level }]);
  }

  private push(op: Operation, lines: LogLine[]): void {
    this.feed.push(op.projectId, op.folder, op.run.id, lines);
  }

  private touch(op: Operation): void {
    op.run = { ...op.run, updatedAt: this.stamp() };
    this.runs.set(op.projectId, op.run);
    void this.persist(op.projectId, op.folder, op.run);
    this.emitStatusSoon(op.projectId, op.folder);
  }

  private async patch(op: Operation, patch: Partial<StoredRun>): Promise<void> {
    op.run = { ...op.run, ...patch, updatedAt: this.stamp() };
    await this.save(op.projectId, op.folder, op.run);
  }

  private async save(projectId: string, folder: string, run: StoredRun): Promise<void> {
    this.runs.set(projectId, run);
    this.feed.flush(projectId);
    await this.persist(projectId, folder, run);
    this.feed.emit(projectId, { name: "status", data: await this.statusOf(projectId, folder) });
  }

  private persist(projectId: string, folder: string, run: StoredRun): Promise<unknown> {
    return this.feed.serial(projectId, `record of run ${run.id}`, () => this.deps.workspace.writeRun(folder, run));
  }

  private emitStatusSoon(projectId: string, folder: string): void {
    if (this.statusTimers.has(projectId)) return;
    this.statusTimers.set(
      projectId,
      setTimeout(() => {
        this.statusTimers.delete(projectId);
        void this.statusOf(projectId, folder).then((data) => this.feed.emit(projectId, { name: "status", data }));
      }, STATUS_THROTTLE_MS),
    );
  }

  private async linesOf(projectId: string, folder: string, runId: string): Promise<LogLine[]> {
    return this.feed.cachedLog(projectId, runId) ?? (await this.deps.workspace.readLog(folder, runId)).slice(-LOG_LINES_KEPT);
  }

  private async statusOf(projectId: string, folder: string): Promise<DeployStatusResponse> {
    const before = await this.latest(projectId, folder);
    const revision = this.checks.revision(projectId);
    const deploymentRead = this.deps.workspace.readDeployment(folder);
    const [settings, deployment, diagram, record, saved, stackReads] = await Promise.all([
      this.settingsOf(folder),
      deploymentRead,
      // A diagram that can't be read must not hide the state of the deploy. Starting a run reports it.
      this.diagramOf(projectId).catch(newDiagram),
      this.records.read(folder),
      this.deps.workspace.readCloudCheck(folder),
      this.stackReads(folder, deploymentRead),
    ]);
    // No await from here on, so the run and `busy` belong to the same moment.
    const run = this.currentRun(projectId);
    // The run moved on during the reads, so the deployment may be older than its result.
    if (this.movedOn(projectId, before) || this.checks.revision(projectId) !== revision) return this.statusOf(projectId, folder);
    const resources = deployment?.resources ?? [];
    return {
      settings,
      run: run ? toPublic(run) : null,
      deployment,
      targets: { deploy: runTargets("deploy", diagram, resources), destroy: runTargets("destroy", diagram, resources) },
      busy: this.isWorking(projectId),
      simulated: this.deps.simulated ?? false,
      sync: deploySync({ record, saved, diagram, deployed: resources, checking: this.isChecking(projectId) }),
      stack: this.stackNow(projectId, stackReads, diagram),
    };
  }

  private async stackReads(folder: string, deployment: Promise<Deployment | null>): Promise<StackReads> {
    const [history, resources] = await Promise.all([this.deps.workspace.readHistory(folder), recordedResources(this.deps.recordedState, folder, deployment)]);
    return { history, resources: resources.length };
  }

  private stackNow(projectId: string, reads: StackReads, { nodes }: Diagram): ProjectStack {
    return projectStack({ ...reads, nodes, busy: this.isWorking(projectId), current: this.currentRun(projectId) });
  }

  private movedOn(projectId: string, before: StoredRun | null): boolean {
    const run = this.currentRun(projectId);
    return run?.id !== before?.id || run?.status !== before?.status;
  }

  private async savedSync(projectId: string, folder: string, diagram: Diagram, deployed: readonly DeployedResource[]): Promise<DeploySync> {
    const revision = this.checks.revision(projectId);
    const [record, saved] = await Promise.all([this.records.read(folder), this.deps.workspace.readCloudCheck(folder)]);
    if (this.checks.revision(projectId) !== revision) return this.savedSync(projectId, folder, diagram, deployed);
    return deploySync({ record, saved, diagram, deployed, checking: this.isChecking(projectId) });
  }

  private isChecking(projectId: string): boolean {
    const ending = this.operations.get(projectId)?.op.run.status;
    const checkFollowsRun = this.checks.enabled && ending !== undefined && ending !== "running" && ending !== "review";
    return checkFollowsRun || this.checks.isChecking(projectId);
  }

  /**
   * What people see as busy, which isn't who holds the lock (`isBusy`). In some clouds a plan waiting for approval counts
   * until it is approved or discarded, even after a refused approval. A run that only has its last writes left doesn't.
   */
  private isWorking(projectId: string): boolean {
    const run = this.currentRun(projectId);
    if (run?.status === "review" && run.clouds.some((cloud) => this.clouds[cloud].busyInReview)) return true;
    const current = this.operations.get(projectId);
    return this.isBusy(projectId) && (!current || isActive(current.op.run));
  }

  private currentRun(projectId: string): StoredRun | null {
    return this.operations.get(projectId)?.op.run ?? this.runs.get(projectId) ?? null;
  }

  private async latest(projectId: string, folder: string): Promise<StoredRun | null> {
    const cached = this.currentRun(projectId);
    if (cached) return cached;
    const stored = await this.deps.workspace.latestRun(folder);
    if (!stored) return null;
    if (isActive(stored)) {
      const inState = await this.proof?.trackedAddresses(folder).catch(() => null);
      const startedMeanwhile = this.currentRun(projectId);
      if (startedMeanwhile) return startedMeanwhile;
      const at = this.stamp();
      const interrupted: StoredRun = { ...stored, status: "failed", error: INTERRUPTED, finishedAt: at, updatedAt: at, steps: closeOpenSteps(stored.steps, "failed", at), ...closed(stored, "failed", inState ?? new Set()) };
      this.runs.set(projectId, interrupted);
      if (!interrupted.stepsFilledIn) await this.persist(projectId, folder, interrupted);
      return interrupted;
    }
    this.runs.set(projectId, stored);
    return stored;
  }

  private async settingsOf(folder: string): Promise<DeploySettings> {
    return (await this.deps.workspace.readSettings(folder)) ?? DEFAULT_SETTINGS;
  }

  private async folderOf(projectId: string): Promise<string> {
    return this.deps.uow.run(async (tx) => (await tx.projects.get(projectId)).folder);
  }

  private async keyTargets(projectId: string, diagram: Diagram): Promise<KeyTarget[]> {
    const services = externalServices(diagram);
    if (!services.length) return [];
    const store = this.deps.keys;
    if (!store || !this.deps.secrets) throw new InvalidState("This Bifrost server has no key store, so it can't deploy external services.");
    for (const node of services)
      if (!(await store.has(keyRefOf(projectId, node)))) throw new InvalidInput(`Cannot deploy: ${missingKeyMessage(node)}`);
    const names = new Map(nameNodes(diagram.nodes).map((n) => [n.node.id, n]));
    const clouds = externalServiceClouds(diagram);
    return services.flatMap((node) => {
      const named = names.get(node.id);
      if (!named) return [];
      const { service } = keyRefOf(projectId, node);
      return (clouds.get(node.id) ?? []).map((cloud) => ({ cloud, nodeId: node.id, service, output: secretOutput(named, cloud), keyLabel: keyLabelOf(node) }));
    });
  }

  private diagramOf(projectId: string): Promise<Diagram> {
    return this.deps.uow.run((tx) => tx.diagrams.get(projectId).catch(newDiagramIfMissing));
  }

  /** The files declare exactly the targets, so a destroy never asks for the variables of a cloud it doesn't touch. */
  private async snapshot(projectId: string, kind: DeployKind, tracked: readonly DeployedResource[], confirmation: Confirmation): Promise<Snapshot> {
    return this.deps.uow.run(async (tx) => {
      const project = await tx.projects.get(projectId);
      const diagram = await tx.diagrams.get(projectId).catch(newDiagramIfMissing);
      const targets = runTargets(kind, diagram, tracked);
      ensureTargetsConfirmed(targets, confirmation);
      const { terraform, handoff } = await regenerateArtifacts(tx, projectId, project.name, diagram);
      ensureDeployable(kind, diagram, terraform.warnings);
      const files = this.generate(diagram, project.name, handoff.plan.layout, targets, tracked.map((r) => r.type), projectId);
      return { files, diagram, targets };
    });
  }

  private stamp(): string {
    return this.now().toISOString();
  }
}
