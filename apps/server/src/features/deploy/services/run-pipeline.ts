import { maskAccount, principalOf, type Deployment, type LogLevel, type LogLine, type StepId, type StepStatus } from "@bifrost/shared";
import { closeOpenSteps, hasStep, withStep } from "../domain/pipeline.js";
import type { AwsAccounts, DeployWorkspace, StoredRun, TerraformCommand, TerraformRunner } from "../domain/ports.js";
import { changeCount, ensureConfirmedAccount, ensureRegionCanChange, ensureSameAccount, withAllStatuses, withResourceStatus } from "../domain/rules.js";
import { parseUiLine, summarizePlan, summarizeState } from "../domain/terraform-json.js";

export interface Operation {
  projectId: string;
  folder: string;
  run: StoredRun;
  dir: string;
  abort: AbortController;
  step: StepId;
  firstError: string | null;
  diagnosticsFrom: number;
}

export interface StartContext {
  confirmedAccount: string;
  deployment: Deployment | null;
  fileCount: number;
}

export interface PipelineHost {
  runner: TerraformRunner;
  workspace: DeployWorkspace;
  aws: AwsAccounts;
  patch: (op: Operation, patch: Partial<StoredRun>) => Promise<void>;
  say: (op: Operation, level: LogLevel, text: string) => void;
  push: (op: Operation, lines: LogLine[]) => void;
  touch: (op: Operation) => void;
  stamp: () => string;
}

type StepWork = () => Promise<string | null>;

const PLAN_FILE = "plan.tfplan";
const CANCELLED = "Cancelado por el usuario.";

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

function seconds(from: string, to: string): string {
  const s = Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

export class RunPipeline {
  constructor(private readonly host: PipelineHost) {}

  async run(op: Operation, context: StartContext): Promise<void> {
    const ready =
      (await this.step(op, "prepare", () => this.prepare(op, context))) &&
      (await this.step(op, "init", () => this.init(op))) &&
      (!hasStep(op.run, "validate") || (await this.step(op, "validate", () => this.tf(op, { op: "validate" }, "terraform validate")))) &&
      (await this.step(op, "plan", () => this.plan(op)));
    if (!ready) return;

    if (changeCount(op.run.plan) === 0) {
      await this.mark(op, ["review", "apply"], "skipped");
      if (await this.step(op, "outputs", () => this.readOutputs(op))) await this.succeed(op);
      return;
    }
    if (hasStep(op.run, "review")) {
      op.step = "review";
      this.host.say(op, "note", "Bifrost: el plan espera tu revisión. Apruébalo para aplicarlo o descártalo.");
      await this.host.patch(op, { status: "review", steps: withStep(op.run.steps, "review", "waiting", this.host.stamp()) });
      return;
    }
    await this.applyAndRead(op);
  }

  async applyAndRead(op: Operation): Promise<void> {
    if (op.run.plan) await this.host.patch(op, { plan: withAllStatuses(op.run.plan, () => "pending") });
    const applied = await this.step(op, "apply", () => this.apply(op));
    if (applied && (await this.step(op, "outputs", () => this.readOutputs(op)))) await this.succeed(op);
  }

  private async prepare(op: Operation, { confirmedAccount, deployment, fileCount }: StartContext): Promise<string | null> {
    const { profile, region } = op.run;
    this.host.say(op, "info", `Snapshot del diagrama: ${fileCount} archivos .tf en deploy/runs/${op.run.id}`);
    this.host.say(op, "info", `Verificando la cuenta del perfil ${profile} en ${region}…`);
    ensureRegionCanChange(deployment, op.run);
    const identity = await this.host.aws.identity({ profile, region });
    ensureConfirmedAccount(confirmedAccount, identity.account);
    ensureSameAccount(deployment, identity.account);
    op.run = { ...op.run, account: identity.account, arn: identity.arn };
    this.host.say(op, "ok", `Cuenta ${maskAccount(identity.account)}${identity.arn ? ` (${principalOf(identity.arn)})` : ""}, perfil ${profile}, región ${region}.`);
    return null;
  }

  private async init(op: Operation): Promise<string | null> {
    const error = await this.tf(op, { op: "init" }, "terraform init");
    if (!error) await this.host.workspace.keepLockFile(op.folder, op.run.id);
    return error;
  }

  private async plan(op: Operation): Promise<string | null> {
    const error = await this.tf(op, { op: "plan", destroy: op.run.kind === "destroy", planFile: PLAN_FILE }, "terraform plan");
    if (error) return error;
    const shown = await this.terraform(op, { op: "show-plan", planFile: PLAN_FILE });
    if (shown.exitCode !== 0) return this.stepError(op) ?? `terraform show terminó con código ${shown.exitCode}.`;
    const summary = summarizePlan(JSON.parse(shown.stdout), op.run.index);
    op.run = { ...op.run, plan: summary };
    this.host.say(
      op,
      "note",
      changeCount(summary) === 0
        ? "Bifrost: sin cambios, la infraestructura ya coincide con el diagrama."
        : `Bifrost: plan listo, ${summary.add} por crear, ${summary.change} por cambiar y ${summary.destroy} por destruir.`,
    );
    return null;
  }

  private async apply(op: Operation): Promise<string | null> {
    const error = await this.tf(op, { op: "apply", planFile: PLAN_FILE }, op.run.kind === "destroy" ? "terraform destroy" : "terraform apply");
    const ok = error === null && !op.abort.signal.aborted;
    if (op.run.plan) op.run = { ...op.run, plan: withAllStatuses(op.run.plan, (s) => (s === "running" ? (ok ? "done" : "failed") : s)) };
    if (!ok) {
      this.host.say(op, "info", "Bifrost: leyendo el estado para registrar lo que sí se aplicó…");
      await this.refreshDeployment(op).catch(() => null);
    }
    return error;
  }

  private async readOutputs(op: Operation): Promise<string | null> {
    const outputs = await this.refreshDeployment(op);
    if (outputs === null) return this.stepError(op) ?? "No se pudo leer el estado después de aplicar.";
    op.run = { ...op.run, outputs };
    if (!outputs.length) this.host.say(op, "info", "Sin outputs.");
    for (const o of outputs) this.host.say(op, "info", `${o.name} = ${o.sensitive ? "(sensible, oculto)" : o.value}`);
    return null;
  }

  private async refreshDeployment(op: Operation): Promise<Deployment["outputs"] | null> {
    const shown = await this.terraform(op, { op: "show-state" });
    if (shown.exitCode !== 0) return null;
    const { resources, outputs } = summarizeState(JSON.parse(shown.stdout || "{}"), op.run.index);
    const { account, region, profile } = op.run;
    await this.host.workspace.writeDeployment(op.folder, { account, region, profile, updatedAt: this.host.stamp(), resources, outputs });
    return outputs;
  }

  private async step(op: Operation, id: StepId, work: StepWork): Promise<boolean> {
    if (op.abort.signal.aborted) {
      await this.end(op, "cancelled", CANCELLED);
      return false;
    }
    op.step = id;
    op.firstError = null;
    op.diagnosticsFrom = op.run.diagnostics.length;
    await this.host.patch(op, { steps: withStep(op.run.steps, id, "running", this.host.stamp()) });
    let error: string | null;
    try {
      error = await work();
    } catch (err) {
      error = errorText(err);
    }
    if (op.abort.signal.aborted) {
      await this.end(op, "cancelled", CANCELLED);
      return false;
    }
    if (error) {
      await this.end(op, "failed", error);
      return false;
    }
    await this.host.patch(op, { steps: withStep(op.run.steps, id, "succeeded", this.host.stamp()) });
    return true;
  }

  private async tf(op: Operation, command: TerraformCommand, label: string): Promise<string | null> {
    const result = await this.terraform(op, command);
    if (result.exitCode === 0) return null;
    return this.stepError(op) ?? `${label} terminó con código ${result.exitCode}. Revisa el registro.`;
  }

  private stepError(op: Operation): string | null {
    return op.run.diagnostics.slice(op.diagnosticsFrom).find((d) => d.severity === "error")?.summary ?? op.firstError;
  }

  private terraform(op: Operation, command: TerraformCommand) {
    return this.host.runner.run(command, {
      cwd: op.dir,
      aws: { profile: op.run.profile, region: op.run.region },
      signal: op.abort.signal,
      onLine: (line) => {
        const { message, level, raw, event } = parseUiLine(line);
        if (message) this.host.push(op, message.split("\n").map((text, i) => ({ step: op.step, text, level, ...(raw && i === 0 ? { raw } : {}) })));
        if (level === "error" && !op.firstError && event.kind !== "diagnostic") op.firstError = message.split("\n")[0] ?? null;
        if (event.kind === "diagnostic") {
          op.run = { ...op.run, diagnostics: [...op.run.diagnostics, event.diagnostic] };
          this.host.touch(op);
        } else if (event.kind !== "none" && op.run.plan) {
          const status = event.kind === "start" ? "running" : event.kind === "complete" ? "done" : "failed";
          op.run = { ...op.run, plan: withResourceStatus(op.run.plan, event.address, status) };
          this.host.touch(op);
        }
      },
    });
  }

  private async mark(op: Operation, ids: StepId[], status: StepStatus): Promise<void> {
    let steps = op.run.steps;
    for (const id of ids) steps = withStep(steps, id, status, this.host.stamp());
    await this.host.patch(op, { steps });
  }

  private async succeed(op: Operation): Promise<void> {
    const at = this.host.stamp();
    const verb = op.run.kind === "destroy" ? "Destrucción completada" : "Despliegue completado";
    this.host.say(op, "ok", `Bifrost: ${verb} en ${seconds(op.run.createdAt, at)}.`);
    await this.host.patch(op, { status: "succeeded", finishedAt: at, error: null });
  }

  async end(op: Operation, status: "failed" | "cancelled", error: string): Promise<void> {
    const at = this.host.stamp();
    this.host.say(op, status === "failed" ? "error" : "warn", status === "failed" ? `Bifrost: falló. ${error}` : "Bifrost: operación cancelada.");
    await this.host.patch(op, { status, error, finishedAt: at, steps: closeOpenSteps(op.run.steps, status, at) });
  }
}
