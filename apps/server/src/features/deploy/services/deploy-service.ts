import { randomBytes } from "node:crypto";
import {
  type AwsIdentity,
  type DeployKind,
  type DeployLogEvent,
  type DeployRun,
  type DeploySettings,
  type DeployStatusResponse,
  type LogLevel,
  type LogLine,
  type TerraformFile,
} from "@bifrost/shared";
import { Conflict, InvalidInput, NotFound } from "../../../shared/errors.js";
import { ProjectLocks } from "../../../shared/project-locks.js";
import type { UnitOfWork } from "../../../shared/uow.js";
import { newDiagramIfMissing, type Diagram } from "../../../shared/diagram.js";
import { regenerateArtifacts } from "../../artifacts/services/regenerate.js";
import type { CodeLayout } from "../../terraform/domain/model.js";
import { indexAddresses } from "../domain/addresses.js";
import { closeOpenSteps, stepsFor, withStep } from "../domain/pipeline.js";
import type { AwsAccounts, DeployWorkspace, StoredRun, TerraformRunner } from "../domain/ports.js";
import {
  DEFAULT_SETTINGS,
  LOG_LINES_KEPT,
  RUNS_KEPT,
  ensureAccountUnchanged,
  ensureAwaitingReview,
  ensureDeployable,
  ensureRegionCanChange,
  hasResources,
  isActive,
  newRunId,
} from "../domain/rules.js";
import { RunFeed, type DeployListener } from "./run-feed.js";
import { RunPipeline, type Operation, type StartContext } from "./run-pipeline.js";

export type { DeployEvent, DeployListener } from "./run-feed.js";

export type GenerateFiles = (diagram: Diagram, projectName: string, code: CodeLayout) => TerraformFile[];

export interface DeployServiceDeps {
  uow: UnitOfWork;
  workspace: DeployWorkspace;
  runner: TerraformRunner;
  aws: AwsAccounts;
  locks?: ProjectLocks;
  simulated?: boolean;
  generate?: GenerateFiles;
  now?: () => Date;
  randomId?: () => string;
}

const STATUS_THROTTLE_MS = 60;
const INTERRUPTED = "Interrumpido: el servidor se detuvo durante la operación. Revisa el registro y vuelve a desplegar.";

const toPublic = ({ index: _index, ...run }: StoredRun): DeployRun => run;
const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export class DeployService {
  private readonly locks: ProjectLocks;
  private readonly operations = new Map<string, { op: Operation; done: Promise<void> }>();
  private readonly runs = new Map<string, StoredRun>();
  private readonly statusTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly feed: RunFeed;
  private readonly now: () => Date;
  private readonly randomId: () => string;
  private readonly generate: GenerateFiles | null;
  private readonly steps: RunPipeline;

  constructor(private readonly deps: DeployServiceDeps) {
    this.feed = new RunFeed(deps.workspace);
    this.locks = deps.locks ?? new ProjectLocks();
    this.now = deps.now ?? (() => new Date());
    this.randomId = deps.randomId ?? (() => randomBytes(3).toString("hex"));
    this.generate = deps.generate ?? null;
    this.steps = new RunPipeline({
      runner: deps.runner,
      workspace: deps.workspace,
      aws: deps.aws,
      patch: (op, patch) => this.patch(op, patch),
      say: (op, level, text) => this.say(op, level, text),
      push: (op, lines) => this.push(op, lines),
      touch: (op) => this.touch(op),
      stamp: () => this.stamp(),
    });
  }

  async status(projectId: string): Promise<DeployStatusResponse> {
    return this.statusOf(projectId, await this.folderOf(projectId));
  }

  async log(projectId: string): Promise<DeployLogEvent | null> {
    const folder = await this.folderOf(projectId);
    const run = await this.latest(projectId, folder);
    if (!run) return null;
    return { runId: run.id, lines: await this.linesOf(projectId, folder, run.id) };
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

  async updateSettings(projectId: string, settings: DeploySettings): Promise<DeployStatusResponse> {
    const folder = await this.folderOf(projectId);
    if (this.isBusy(projectId)) throw new Conflict("Hay una operación en curso. Espera a que termine para cambiar la configuración.");
    ensureRegionCanChange(await this.deps.workspace.readDeployment(folder), settings);
    await this.deps.workspace.writeSettings(folder, settings);
    const status = await this.statusOf(projectId, folder);
    this.feed.emit(projectId, { name: "status", data: status });
    return status;
  }

  async profiles(): Promise<string[]> {
    return this.deps.aws.profiles();
  }

  async identity(projectId: string): Promise<AwsIdentity> {
    const folder = await this.folderOf(projectId);
    return this.deps.aws.identity(await this.settingsOf(folder));
  }

  async start(projectId: string, kind: DeployKind, confirmedAccount: string): Promise<DeployRun> {
    this.acquire(projectId);
    try {
      const { folder, files } = await this.snapshot(projectId, kind);
      const settings = await this.settingsOf(folder);
      const deployment = await this.deps.workspace.readDeployment(folder);
      if (kind === "destroy" && !hasResources(deployment)) throw new InvalidInput("No hay recursos desplegados que destruir.");

      const previous = await this.latest(projectId, folder);
      if (previous?.status === "review") await this.save(projectId, folder, this.discarded(previous));

      const id = newRunId(this.now(), this.randomId());
      const dir = await this.deps.workspace.createRun(folder, id, files);
      const at = this.stamp();
      const run: StoredRun = {
        id,
        kind,
        status: "running",
        steps: stepsFor(kind, settings.reviewPlan),
        createdAt: at,
        updatedAt: at,
        finishedAt: null,
        profile: settings.profile,
        region: settings.region,
        account: "",
        arn: "",
        plan: null,
        diagnostics: [],
        outputs: [],
        error: null,
        cancelRequested: false,
        index: indexAddresses(files),
      };
      this.feed.resetLog(projectId, id);
      await this.save(projectId, folder, run);
      const context: StartContext = { confirmedAccount, deployment, fileCount: files.length };
      this.launch(this.operation(projectId, folder, run, dir), (op) => this.steps.run(op, context));
      return toPublic(run);
    } catch (err) {
      this.locks.release(projectId, "deploy");
      throw err;
    }
  }

  async approve(projectId: string, runId: string): Promise<DeployRun> {
    this.acquire(projectId);
    try {
      const folder = await this.folderOf(projectId);
      const waiting = ensureAwaitingReview(await this.latest(projectId, folder), runId);
      const identity = await this.deps.aws.identity({ profile: waiting.profile, region: waiting.region });
      ensureAccountUnchanged(waiting, identity.account);
      const run: StoredRun = { ...waiting, status: "running", steps: withStep(waiting.steps, "review", "succeeded", this.stamp()), updatedAt: this.stamp() };
      this.feed.resetLog(projectId, runId, await this.linesOf(projectId, folder, runId));
      await this.save(projectId, folder, run);
      const op = this.operation(projectId, folder, run, this.deps.workspace.runDir(folder, runId));
      this.launch(op, async (o) => {
        o.step = "review";
        this.say(o, "note", "Bifrost: plan aprobado, aplicando.");
        await this.steps.applyAndRead(o);
      });
      return toPublic(run);
    } catch (err) {
      this.locks.release(projectId, "deploy");
      throw err;
    }
  }

  async cancel(projectId: string, runId: string): Promise<DeployRun> {
    const folder = await this.folderOf(projectId);
    const current = this.operations.get(projectId)?.op;
    if (current && current.run.id === runId) {
      if (!current.run.cancelRequested) {
        current.run = { ...current.run, cancelRequested: true, updatedAt: this.stamp() };
        this.say(current, "warn", "Bifrost: cancelación pedida, esperando a que Terraform se detenga de forma segura…");
        await this.save(projectId, folder, current.run);
        current.abort.abort();
      }
      return toPublic(current.run);
    }
    return this.discard(projectId, runId);
  }

  async discard(projectId: string, runId: string): Promise<DeployRun> {
    const folder = await this.folderOf(projectId);
    const run = await this.latest(projectId, folder);
    if (!run || run.id !== runId) throw new NotFound(`run ${runId}`);
    if (isActive(run)) throw new Conflict("La operación sigue en curso. Cancélala primero.");
    if (run.status !== "review") return toPublic(run);
    const discarded = this.discarded(run);
    await this.save(projectId, folder, discarded);
    return toPublic(discarded);
  }

  subscribe(projectId: string, listener: DeployListener): () => void {
    return this.feed.subscribe(projectId, listener);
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
    await Promise.allSettled(running.map((r) => r.done));
  }

  private discarded(run: StoredRun): StoredRun {
    const at = this.stamp();
    return { ...run, status: "discarded", finishedAt: at, updatedAt: at, steps: closeOpenSteps(run.steps, "cancelled", at) };
  }

  private operation(projectId: string, folder: string, run: StoredRun, dir: string): Operation {
    return { projectId, folder, run, dir, abort: new AbortController(), step: "prepare", firstError: null, diagnosticsFrom: 0 };
  }

  private acquire(projectId: string): void {
    this.locks.acquire(projectId, "deploy");
  }

  private launch(op: Operation, work: (op: Operation) => Promise<void>): void {
    const done = work(op)
      .catch(async (err: unknown) => {
        await this.steps.end(op, "failed", `Error inesperado: ${errorText(err)}`);
      })
      .finally(async () => {
        await this.feed.drained(op.projectId);
        this.operations.delete(op.projectId);
        this.locks.release(op.projectId, "deploy");
        await this.deps.workspace.pruneRuns(op.folder, RUNS_KEPT).catch(() => undefined);
        this.feed.emit(op.projectId, { name: "status", data: await this.statusOf(op.projectId, op.folder) });
      });
    this.operations.set(op.projectId, { op, done });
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
    return this.feed.serial(projectId, () => this.deps.workspace.writeRun(folder, run));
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
    const run = await this.latest(projectId, folder);
    return {
      settings: await this.settingsOf(folder),
      run: run ? toPublic(run) : null,
      deployment: await this.deps.workspace.readDeployment(folder),
      busy: this.isBusy(projectId),
      simulated: this.deps.simulated ?? false,
    };
  }

  private async latest(projectId: string, folder: string): Promise<StoredRun | null> {
    const cached = this.operations.get(projectId)?.op.run ?? this.runs.get(projectId);
    if (cached) return cached;
    const stored = await this.deps.workspace.latestRun(folder);
    if (!stored) return null;
    if (isActive(stored)) {
      const at = this.stamp();
      const interrupted: StoredRun = { ...stored, status: "failed", error: INTERRUPTED, finishedAt: at, updatedAt: at, steps: closeOpenSteps(stored.steps, "failed", at) };
      this.runs.set(projectId, interrupted);
      await this.persist(projectId, folder, interrupted);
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

  private async snapshot(projectId: string, kind: DeployKind): Promise<{ folder: string; files: TerraformFile[] }> {
    return this.deps.uow.run(async (tx) => {
      const project = await tx.projects.get(projectId);
      const diagram = await tx.diagrams.get(projectId).catch(newDiagramIfMissing);
      ensureDeployable(kind, diagram);
      const { terraform, handoff } = await regenerateArtifacts(tx, projectId, project.name, diagram);
      return { folder: project.folder, files: this.generate ? this.generate(diagram, project.name, handoff.plan.layout) : terraform.files };
    });
  }

  private stamp(): string {
    return this.now().toISOString();
  }
}
