import { CLOUD_IDS, DEFAULT_PROVIDER, type CloudProvider, type StepId, type StepStatus } from "@bifrost/shared";
import { untilAborted } from "../../../shared/abort.js";
import { AdoptionSteps } from "../adoption/services/adoption-steps.js";
import { CANCELLED, closeOpenSteps, hasStep, INTERRUPTED, withStep } from "../domain/pipeline.js";
import type { KeyTarget } from "../domain/ports.js";
import { changeCount, withAllStatuses } from "../domain/rules.js";
import type { RunWork, StartContext } from "./deploy-cloud.js";
import { forgetErrors, PAUSED, WAITING_FOR_REVIEW, type Operation, type PipelineHost, type StepOutcome } from "./operation.js";
import { TerraformSteps } from "./terraform-steps.js";

type StepWork = () => Promise<StepOutcome>;

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

const joinErrors = (errors: ReadonlyArray<string | null>): string | null => errors.filter((e) => e !== null).join(" ") || null;

function seconds(from: string, to: string): string {
  const s = Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

export class RunPipeline {
  private readonly terraform: TerraformSteps;
  private readonly adoption: AdoptionSteps;

  constructor(private readonly host: PipelineHost) {
    this.terraform = new TerraformSteps(host);
    this.adoption = new AdoptionSteps(host, this.terraform);
  }

  async run(op: Operation, context: StartContext): Promise<void> {
    const ready =
      (await this.step(op, "prepare", () => this.prepare(op, context))) &&
      (await this.step(op, "init", () => this.init(op))) &&
      (!hasStep(op.run, "validate") || (await this.step(op, "validate", () => this.terraform.run(op, { op: "validate" }, "terraform validate")))) &&
      (await this.step(op, "plan", () => this.plan(op)));
    if (!ready) return;

    if (changeCount(op.run.plan) === 0) {
      if (op.run.kind === "deploy") await this.host.recordForChecks.applyReached(op);
      await this.mark(op, ["review", "apply"], "skipped");
      await this.finish(op);
      return;
    }
    if (hasStep(op.run, "review")) {
      op.step = "review";
      this.host.say(op, "note", WAITING_FOR_REVIEW);
      await this.host.patch(op, { status: "review", steps: withStep(op.run.steps, "review", "waiting", this.host.stamp()) });
      return;
    }
    await this.applyAndRead(op);
  }

  async applyAndRead(op: Operation): Promise<void> {
    if (op.run.plan) await this.host.patch(op, { plan: withAllStatuses(op.run.plan, () => "pending") });
    if (await this.step(op, "apply", () => this.apply(op))) await this.finish(op);
  }

  async resumeAdoption(op: Operation): Promise<void> {
    if (await this.step(op, "apply", () => this.adoption.afterApproval(op))) await this.finish(op);
  }

  private async apply(op: Operation): Promise<StepOutcome> {
    if (op.run.kind === "deploy") await this.host.recordForChecks.applyReached(op);
    const error = await this.terraform.apply(op);
    return error === null || op.abort.signal.aborted ? error : this.adoption.afterFailedApply(op, error);
  }

  private async finish(op: Operation): Promise<void> {
    const storesKeys = hasStep(op.run, "keys");
    const read = await this.step(op, "outputs", async () => (await this.readOutputs(op)) ?? (storesKeys ? null : this.cleanUp(op)));
    if (read && (!storesKeys || (await this.step(op, "keys", () => this.storeKeysThenClean(op))))) await this.succeed(op);
  }

  private async storeKeysThenClean(op: Operation): Promise<string | null> {
    const keysError = await this.storeKeys(op);
    const cleanUpError = await this.cleanUp(op).catch(errorText);
    return joinErrors([keysError, cleanUpError]);
  }

  private async cleanUp(op: Operation): Promise<string | null> {
    const errors: Array<string | null> = [];
    for (const cloud of CLOUD_IDS) {
      if (op.abort.signal.aborted) break;
      errors.push((await this.host.clouds[cloud].cleanUp?.(op.folder)) ?? null);
    }
    return joinErrors(errors);
  }

  private work(op: Operation): RunWork {
    return { projectId: op.projectId, folder: op.folder, run: op.run, signal: op.abort.signal, say: (level, text) => this.host.say(op, level, text) };
  }

  /** A cloud that fails doesn't keep the keys of the other one from being stored. */
  private async storeKeys(op: Operation): Promise<string | null> {
    const errors: string[] = [];
    for (const cloud of CLOUD_IDS) {
      const targets = (op.run.keys ?? []).filter((k) => (k.cloud ?? DEFAULT_PROVIDER) === cloud);
      if (op.abort.signal.aborted) return null;
      const error = await this.storeKeysIn(op, cloud, targets)
        .then((failed) => failed ?? this.host.clouds[cloud].afterKeys?.(this.work(op)) ?? null)
        .catch(errorText);
      if (error) errors.push(error);
    }
    return joinErrors(errors);
  }

  private async storeKeysIn(op: Operation, cloud: CloudProvider, targets: readonly KeyTarget[]): Promise<string | null> {
    if (!targets.length) return null;
    const { keys, clouds } = this.host;
    const { secretManager } = clouds[cloud];
    const secrets = clouds[cloud].secretStore(op.run);
    if (!keys || !secrets) return `This Bifrost server has no key store, so it can't put the API keys in ${secretManager}.`;
    for (const key of targets) {
      const secret = op.run.outputs.find((o) => o.name === key.output)?.value;
      if (!secret) return `Could not find the secret for the ${key.keyLabel} in the Terraform outputs.`;
      const value = await keys.read({ projectId: op.projectId, nodeId: key.nodeId, service: key.service });
      if (value === null) return `Add the ${key.keyLabel} in the block properties and deploy again.`;
      op.abort.signal.throwIfAborted();
      this.host.say(op, "info", `Bifrost: storing the ${key.keyLabel} in ${secretManager}…`);
      await untilAborted(secrets.put(secret, value, key.keyLabel), op.abort.signal);
      this.host.say(op, "ok", `${key.keyLabel} stored in ${secrets.shown(secret)}.`);
    }
    return null;
  }

  private async prepare(op: Operation, context: StartContext): Promise<string | null> {
    this.host.say(op, "info", `Diagram snapshot: ${context.fileCount} .tf files in deploy/runs/${op.run.id}`);
    for (const cloud of op.run.clouds) {
      const found = await this.host.clouds[cloud].prepare(this.work(op), context);
      op.run = { ...op.run, ...found };
    }
    if (op.run.kind === "deploy") await this.host.recordForChecks.accountKnown(op);
    return null;
  }

  private async init(op: Operation): Promise<string | null> {
    const error = await this.terraform.run(op, { op: "init" }, "terraform init");
    if (!error) await this.host.workspace.keepLockFile(op.folder, op.run.id);
    return error;
  }

  private async plan(op: Operation): Promise<string | null> {
    const planned = await this.terraform.plan(op);
    if (planned.error !== null) return planned.error;
    const summary = planned.plan;
    op.run = { ...op.run, plan: summary };
    this.host.say(
      op,
      "note",
      changeCount(summary) === 0
        ? "Bifrost: no changes, the infrastructure already matches the diagram."
        : `Bifrost: plan ready, ${summary.add} to create, ${summary.change} to change and ${summary.destroy} to destroy.`,
    );
    for (const cloud of CLOUD_IDS) for (const notice of this.host.clouds[cloud].planNotices?.(op.run, summary) ?? []) this.host.say(op, "warn", notice);
    return null;
  }

  private async readOutputs(op: Operation): Promise<string | null> {
    const read = await this.terraform.readOutputs(op);
    if (read.error !== null) return read.error;
    const { outputs } = read;
    op.run = { ...op.run, outputs };
    if (!outputs.length) this.host.say(op, "info", "No outputs.");
    for (const o of outputs) this.host.say(op, "info", `${o.name} = ${o.sensitive ? "(sensible, oculto)" : o.value}`);
    return null;
  }

  private async step(op: Operation, id: StepId, work: StepWork): Promise<boolean> {
    if (op.abort.signal.aborted) {
      await this.endStopped(op);
      return false;
    }
    op.step = id;
    forgetErrors(op);
    await this.host.patch(op, { steps: withStep(op.run.steps, id, "running", this.host.stamp()) });
    let outcome: StepOutcome;
    try {
      outcome = await work();
    } catch (err) {
      outcome = errorText(err);
    }
    if (op.abort.signal.aborted) {
      await this.endStopped(op);
      return false;
    }
    if (outcome === PAUSED) return false;
    if (outcome) {
      await this.end(op, "failed", this.explained(op, outcome));
      return false;
    }
    await this.host.patch(op, { steps: withStep(op.run.steps, id, "succeeded", this.host.stamp()) });
    return true;
  }

  private explained({ run, diagnosticsFrom, errorsOutsideDiagnostics }: Operation, error: string): string {
    if (run.kind !== "deploy") return error;
    const diagnostics = run.diagnostics.slice(diagnosticsFrom).filter((d) => d.severity === "error");
    const errors = [...diagnostics.map(({ summary, detail }) => `${summary || detail}\n${detail}`), ...errorsOutsideDiagnostics];
    return run.clouds.map((cloud) => this.host.clouds[cloud].explainFailure?.(run, error, errors)).find(Boolean) ?? error;
  }

  private async mark(op: Operation, ids: StepId[], status: StepStatus): Promise<void> {
    let steps = op.run.steps;
    for (const id of ids) steps = withStep(steps, id, status, this.host.stamp());
    await this.host.patch(op, { steps });
  }

  private async succeed(op: Operation): Promise<void> {
    const at = this.host.stamp();
    const verb = op.run.kind === "destroy" ? "Destroy complete" : "Deploy complete";
    this.host.say(op, "ok", `Bifrost: ${verb} in ${seconds(op.run.createdAt, at)}.`);
    if (op.run.kind === "destroy") await this.host.recordForChecks.destroyed(op);
    await this.host.patch(op, { status: "succeeded", finishedAt: at, error: null });
  }

  private endStopped(op: Operation): Promise<void> {
    return op.run.cancelRequested ? this.end(op, "cancelled", CANCELLED) : this.end(op, "failed", INTERRUPTED);
  }

  async end(op: Operation, status: "failed" | "cancelled", error: string): Promise<void> {
    const result = await this.adoption.closing(op, status);
    const at = this.host.stamp();
    this.host.say(op, status === "failed" ? "error" : "warn", status === "failed" ? `Bifrost: failed. ${error}` : "Bifrost: operation cancelled.");
    await this.host.patch(op, { ...result, status, error, finishedAt: at, steps: closeOpenSteps(op.run.steps, status, at) });
  }
}
