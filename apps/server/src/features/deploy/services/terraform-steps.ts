import { cloudsOfResources, type Deployment, type PlanSummary, type ResourceStatus } from "@bifrost/shared";
import { targetsOf } from "../domain/clouds.js";
import { PLAN_FILE } from "../domain/pipeline.js";
import type { TerraformCommand, TerraformResult } from "../domain/ports.js";
import { withAllStatuses, withResourceStatus } from "../domain/rules.js";
import { parseUiLine, summarizePlan, summarizeState } from "../domain/terraform-json.js";
import type { DeployedTarget } from "./deploy-cloud.js";
import type { ErrorText, Operation, PipelineHost } from "./operation.js";

const STATE_AFTER_FAILURE_TIMEOUT_MS = 30_000;

export type PlanResult = { error: ErrorText } | { error: null; plan: PlanSummary };

export class TerraformSteps {
  constructor(private readonly host: PipelineHost) {}

  async run(op: Operation, command: TerraformCommand, label: string): Promise<ErrorText | null> {
    const result = await this.execute(op, command);
    if (result.exitCode === 0) return null;
    return this.stepError(op) ?? `${label} exited with code ${result.exitCode}. Check the log.`;
  }

  async plan(op: Operation): Promise<PlanResult> {
    const error = await this.run(op, { op: "plan", destroy: op.run.kind === "destroy", planFile: PLAN_FILE }, "terraform plan");
    if (error !== null) return { error };
    const shown = await this.execute(op, { op: "show-plan", planFile: PLAN_FILE });
    if (shown.exitCode !== 0) return { error: this.stepError(op) ?? `terraform show exited with code ${shown.exitCode}.` };
    return { error: null, plan: summarizePlan(JSON.parse(shown.stdout), op.run.index) };
  }

  async apply(op: Operation): Promise<ErrorText | null> {
    const error = await this.run(op, { op: "apply", planFile: PLAN_FILE }, op.run.kind === "destroy" ? "terraform destroy" : "terraform apply");
    const stopped = op.abort.signal.aborted;
    const ok = error === null && !stopped;
    const unfinished: ResourceStatus = ok ? "done" : stopped ? "running" : "failed";
    if (op.run.plan) op.run = { ...op.run, plan: withAllStatuses(op.run.plan, (s) => (s === "running" ? unfinished : s)) };
    if (!ok) {
      this.host.say(op, "info", "Bifrost: reading the state to record what was applied…");
      await this.refreshDeployment(op, AbortSignal.timeout(STATE_AFTER_FAILURE_TIMEOUT_MS)).catch(() => null);
    }
    return error;
  }

  async readOutputs(op: Operation): Promise<{ error: ErrorText } | { error: null; outputs: Deployment["outputs"] }> {
    const outputs = await this.refreshDeployment(op, op.abort.signal);
    return outputs === null ? { error: this.stepError(op) ?? "Could not read the state after applying." } : { error: null, outputs };
  }

  private async refreshDeployment(op: Operation, signal: AbortSignal): Promise<Deployment["outputs"] | null> {
    const shown = await this.execute(op, { op: "show-state" }, signal);
    if (shown.exitCode !== 0) return null;
    const { resources, outputs } = summarizeState(JSON.parse(shown.stdout || "{}"), op.run.index);
    const targetOfCloudsWithResources: DeployedTarget = { account: "", region: "", profile: "", gcp: null };
    for (const cloud of cloudsOfResources(resources)) Object.assign(targetOfCloudsWithResources, this.host.clouds[cloud].deployedTarget(op.run));
    await this.host.workspace.writeDeployment(op.folder, { ...targetOfCloudsWithResources, updatedAt: this.host.stamp(), resources, outputs });
    return outputs;
  }

  private stepError(op: Operation): ErrorText | null {
    return op.run.diagnostics.slice(op.diagnosticsFrom).find((d) => d.severity === "error")?.summary ?? op.firstError;
  }

  private execute(op: Operation, command: TerraformCommand, signal = op.abort.signal): Promise<TerraformResult> {
    return this.host.runner.run(command, {
      projectId: op.projectId,
      cwd: op.dir,
      ...targetsOf(op.run),
      signal,
      onLine: (line) => {
        const { message, level, raw, event } = parseUiLine(line);
        if (message) this.host.push(op, message.split("\n").map((text, i) => ({ step: op.step, text, level, ...(raw && i === 0 ? { raw } : {}) })));
        const firstLine = message.split("\n")[0] ?? null;
        if (level === "error" && event.kind !== "diagnostic") {
          op.firstError ||= firstLine;
          op.errorsOutsideDiagnostics.push(message);
        }
        if (level === "error" && event.kind === "none") op.errorOutsideDiagnostics ||= firstLine;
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
}
