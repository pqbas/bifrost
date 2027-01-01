import { cloudOfResourceType, type ChangeAction, type CloudProvider, type DeployRun, type PlanSummary, type ResourceStatus, type RunAdoption } from "@bifrost/shared";
import { placeText } from "#server/features/deploy/check/domain/failures.js";
import { hasStep, withStep } from "#server/features/deploy/domain/pipeline.js";
import type { StoredRun } from "#server/features/deploy/domain/ports.js";
import { withAllStatuses } from "#server/features/deploy/domain/rules.js";
import { forgetErrors, PAUSED, WAITING_FOR_REVIEW, type ErrorText, type Operation, type PipelineHost, type StepOutcome } from "#server/features/deploy/services/operation.js";
import type { TerraformSteps } from "#server/features/deploy/services/terraform-steps.js";
import { adopted, adopting, closed, isOpen, opened, rejected, retriedPlan, waiting } from "../domain/adoption.js";
import { classifyErrors, type ClassifiedErrors } from "../domain/conflicts.js";
import { importFile } from "../domain/import-file.js";
import { placeOfRun } from "../domain/places.js";
import { adoptedLine, checkingLine, newPlanLine, onlyOnceText, PROVEN, rejectionText, unsafePlanText } from "../domain/texts.js";
import type { OwnershipProof } from "./ownership-proof.js";

const BRINGS_INTO_STATE: ReadonlySet<ChangeAction> = new Set(["create", "replace", "adopt"]);
const REMOVES: ReadonlySet<ChangeAction> = new Set(["delete", "replace"]);

const withNewStatuses = (plan: PlanSummary, status: ResourceStatus): PlanSummary => withAllStatuses(plan, (current) => current ?? status);

const markAdopted = (plan: PlanSummary): PlanSummary => ({ ...plan, resources: plan.resources.map((r) => (r.action === "adopt" ? { ...r, status: "done" } : r)) });

function placeIn(cloud: CloudProvider, run: StoredRun): string {
  const place = placeOfRun(cloud, run);
  return place ? placeText(cloud, place) : "the cloud";
}

export class AdoptionSteps {
  constructor(
    private readonly host: PipelineHost,
    private readonly terraform: TerraformSteps,
  ) {}

  async afterFailedApply(op: Operation, error: ErrorText): Promise<StepOutcome> {
    const { proof } = this.host;
    if (!proof || op.run.kind !== "deploy") return error;
    const errors = await this.errorsOfApply(op, proof);
    if (!errors) return error;
    if (errors.firstOther !== null) return errors.firstOther;
    if (errors.firstConflict === null) return error;
    return this.open(op, proof, errors.addresses);
  }

  async afterApproval(op: Operation): Promise<StepOutcome> {
    const { proof } = this.host;
    const { adoption } = op.run;
    if (!proof || !adoption) return "This Bifrost server can't check who created the resources, so it didn't adopt them.";
    const rejection = await this.checkProof(op, proof, adoption);
    return rejection ?? this.retry(op, proof, adoption);
  }

  async closing(op: Operation, status: "failed" | "cancelled"): Promise<Pick<DeployRun, "adoption" | "plan">> {
    if (!isOpen(op.run.adoption)) return { adoption: op.run.adoption, plan: op.run.plan };
    const inState = await this.host.proof?.trackedAddresses(op.folder).catch(() => null);
    const result = closed(op.run, status, inState ?? new Set());
    this.sayAdopted(op, result.adoption);
    return result;
  }

  private async open(op: Operation, proof: OwnershipProof, addresses: readonly string[]): Promise<StepOutcome> {
    const adoption = opened(await proof.resourcesOf(op.folder, op.run, addresses));
    await this.host.patch(op, { adoption });
    const rejection = await this.checkProof(op, proof, adoption);
    if (rejection !== null) return rejection;

    this.host.say(op, "note", PROVEN);
    await this.host.workspace.writeAdoption(op.folder, op.run.id, importFile(adoption.resources, op.run));
    forgetErrors(op);
    const planned = await this.terraform.plan(op);
    if (planned.error !== null) return planned.error;
    if (op.abort.signal.aborted) return null;
    const unsafe = this.rejectUnsafe(op, adoption, planned.plan);
    if (unsafe !== null) return unsafe;

    this.host.say(op, "note", newPlanLine(planned.plan));
    const plan = retriedPlan(op.run.plan, planned.plan);
    if (hasStep(op.run, "review")) return this.pauseForReview(op, adoption, plan);
    op.run = { ...op.run, plan };
    return this.retry(op, proof, adoption);
  }

  private async pauseForReview(op: Operation, adoption: RunAdoption, plan: PlanSummary): Promise<typeof PAUSED> {
    this.host.say(op, "note", WAITING_FOR_REVIEW);
    const at = this.host.stamp();
    const steps = withStep(withStep(op.run.steps, "review", "waiting", at), "apply", "waiting", at);
    await this.host.patch(op, { status: "review", steps, plan, adoption: waiting(adoption) });
    return PAUSED;
  }

  private async checkProof(op: Operation, proof: OwnershipProof, adoption: RunAdoption): Promise<ErrorText | null> {
    const { projectId, folder, run, abort } = op;
    const { resources } = adoption;
    this.host.say(op, "note", checkingLine(resources));
    const rejections = await proof.rejections({ projectId, folder, run, resources }, abort.signal);
    abort.signal.throwIfAborted();
    if (!rejections.size) return null;
    const message = rejectionText(resources, rejections, (cloud) => placeIn(cloud, run));
    op.run = { ...op.run, adoption: rejected(adoption, message, (address) => rejections.get(address)?.reason ?? null) };
    return message;
  }

  private rejectUnsafe(op: Operation, adoption: RunAdoption, plan: PlanSummary): ErrorText | null {
    const removed = plan.resources.filter((r) => REMOVES.has(r.action)).map((r) => r.address);
    const included = new Set(plan.resources.filter((r) => r.action === "adopt").map((r) => r.address));
    const missing = adoption.resources.filter((r) => !included.has(r.address));
    if (!removed.length && !missing.length) return null;
    const message = unsafePlanText(adoption.resources, { removed, missing });
    op.run = { ...op.run, adoption: rejected(adoption, message, () => "unsafe_plan") };
    return message;
  }

  private async retry(op: Operation, proof: OwnershipProof, adoption: RunAdoption): Promise<ErrorText | null> {
    await this.host.patch(op, { adoption: adopting(adoption), plan: op.run.plan && withNewStatuses(op.run.plan, "pending") });
    forgetErrors(op);
    const error = await this.terraform.apply(op);
    if (op.abort.signal.aborted) return error;
    if (error !== null) return this.retryError(op, proof, error);
    const done = adopted(adoption);
    await this.host.patch(op, { adoption: done, plan: op.run.plan && markAdopted(op.run.plan) });
    this.sayAdopted(op, done);
    return null;
  }

  private async retryError(op: Operation, proof: OwnershipProof, error: ErrorText): Promise<ErrorText> {
    const errors = await this.errorsOfApply(op, proof);
    if (!errors) return error;
    if (errors.firstOther !== null) return errors.firstOther;
    return errors.firstConflict === null ? error : onlyOnceText(errors.firstConflict);
  }

  private async errorsOfApply(op: Operation, proof: OwnershipProof): Promise<ClassifiedErrors | null> {
    const inState = await proof.trackedAddresses(op.folder).catch(() => null);
    if (!inState) return null;
    const creatable = new Set((op.run.plan?.resources ?? []).filter((r) => BRINGS_INTO_STATE.has(r.action) && cloudOfResourceType(r.type) !== null).map((r) => r.address));
    return classifyErrors({ diagnostics: op.run.diagnostics.slice(op.diagnosticsFrom), errorOutsideDiagnostics: op.errorOutsideDiagnostics, creatable, inState });
  }

  private sayAdopted(op: Operation, adoption: RunAdoption | null): void {
    const line = adoption && adoptedLine(adoption.resources);
    if (line) this.host.say(op, "ok", line);
  }
}
