import {
  DEFAULT_AWS_PROFILE,
  DEFAULT_AWS_REGION,
  invalidConnections,
  maskAccount,
  type Diagram,
  type DeployKind,
  type AwsTarget,
  type DeployRun,
  type DeploySettings,
  type Deployment,
  type PlanSummary,
  type ResourceStatus,
} from "@bifrost/shared";
import { Conflict, InvalidInput } from "../../../shared/errors.js";
import type { DeployTarget } from "../../handoff/domain/model.js";

export const DEFAULT_SETTINGS: DeploySettings = { profile: DEFAULT_AWS_PROFILE, region: DEFAULT_AWS_REGION, reviewPlan: false };
export const RUNS_KEPT = 8;
export const LOG_LINES_KEPT = 5000;

export const isActive = (run: DeployRun): boolean => run.status === "running";
export const hasResources = (deployment: Deployment | null): boolean => (deployment?.resources.length ?? 0) > 0;
export const changeCount = (plan: PlanSummary | null): number => plan?.resources.length ?? 0;

export function ensureRegionCanChange(deployment: Deployment | null, settings: AwsTarget): void {
  if (hasResources(deployment) && deployment && deployment.region !== settings.region)
    throw new Conflict(`There are resources deployed in ${deployment.region}. Destroy them before changing the region.`);
}

/** A deploy never starts while the diagram has wires with no AWS equivalent. Destroy always may, so infrastructure can be torn down. */
export function ensureDeployable(kind: DeployKind, diagram: Diagram): void {
  if (kind !== "deploy") return;
  const invalid = invalidConnections(diagram);
  const first = invalid[0];
  if (!first) return;
  const problem =
    invalid.length === 1
      ? "a connection that does not exist in AWS. Fix or delete it"
      : `${invalid.length} connections that do not exist in AWS. Fix or delete them`;
  throw new InvalidInput(`Cannot deploy: the diagram has ${problem} on the canvas and deploy again. ${first.arrow}: ${first.reason}`);
}

export function ensureSameAccount(deployment: Deployment | null, account: string): void {
  if (hasResources(deployment) && deployment && deployment.account !== account)
    throw new Conflict(
      `The profile points to account ${maskAccount(account)}, but this project's resources are in account ${maskAccount(deployment.account)}. Choose a profile for that account.`,
    );
}

export function ensureConfirmedAccount(confirmed: string, account: string): void {
  if (confirmed !== account)
    throw new Conflict(`You confirmed account ${maskAccount(confirmed)}, but the profile now points to ${maskAccount(account)}. Deploy again to confirm.`);
}

export function ensureAwaitingReview<T extends DeployRun>(run: T | null, runId: string): T {
  if (!run || run.id !== runId) throw new Conflict("That run is no longer the latest. Deploy again.");
  if (run.status !== "review") throw new Conflict("That run is not waiting for review.");
  if (changeCount(run.plan) === 0) throw new InvalidInput("The plan has no changes to apply.");
  return run;
}

export function ensureAccountUnchanged(run: DeployRun, account: string): void {
  if (run.account !== account)
    throw new Conflict(`The profile ${run.profile} now points to account ${maskAccount(account)}, not ${maskAccount(run.account)}. Deploy again.`);
}

export function withResourceStatus(plan: PlanSummary, address: string, status: ResourceStatus): PlanSummary {
  return { ...plan, resources: plan.resources.map((r) => (r.address === address ? { ...r, status } : r)) };
}

export function withAllStatuses(plan: PlanSummary, update: (current: ResourceStatus | null) => ResourceStatus | null): PlanSummary {
  return { ...plan, resources: plan.resources.map((r) => ({ ...r, status: update(r.status) })) };
}

export function newRunId(now: Date, random: string): string {
  return `${now.toISOString().replace(/[-:]/g, "").replace(".", "")}-${random}`;
}

export function deployTargetOf(deployment: Deployment | null, settings: DeploySettings | null): DeployTarget {
  if (deployment) return { region: deployment.region, account: deployment.account };
  return { region: settings?.region ?? null, account: null };
}
