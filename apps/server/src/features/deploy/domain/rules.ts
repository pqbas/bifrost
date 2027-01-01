import {
  CLOUD_IDS,
  CLOUD_PROVIDERS,
  DEFAULT_AWS_PROFILE,
  DEFAULT_AWS_REGION,
  type CloudProvider,
  type Diagram,
  type DeployKind,
  type DeployRun,
  type DeploySettings,
  type Deployment,
  type PlanSummary,
  type ResourceStatus,
  type TerraformWarning,
} from "@bifrost/shared";
import { Conflict, InvalidInput } from "#server/shared/errors.js";
import type { DeployTarget } from "#server/features/handoff/domain/model.js";
import type { Confirmation } from "./cloud-rules.js";
import { CLOUD_RULES } from "./clouds.js";

export const DEFAULT_SETTINGS: DeploySettings = { profile: DEFAULT_AWS_PROFILE, region: DEFAULT_AWS_REGION, gcp: null, reviewPlan: false };
export const RUNS_KEPT = 8;
export const LOG_LINES_KEPT = 5000;

export const isActive = (run: DeployRun): boolean => run.status === "running";
export const changeCount = (plan: PlanSummary | null): number => plan?.resources.length ?? 0;

/** The person confirms exactly the clouds that the run touches, no more and no less. */
export function ensureTargetsConfirmed(targets: readonly CloudProvider[], confirmation: Confirmation): void {
  const given = (cloud: CloudProvider): boolean => CLOUD_RULES[cloud].confirmation.given(confirmation);
  const missing = CLOUD_IDS.find((cloud) => targets.includes(cloud) && !given(cloud));
  if (missing) throw new InvalidInput(CLOUD_RULES[missing].confirmation.required);
  const extra = CLOUD_IDS.find((cloud) => given(cloud) && !targets.includes(cloud));
  if (extra) throw new InvalidInput(`${CLOUD_PROVIDERS[extra].label} is not a target of this run. Review the target and confirm again.`);
}

/** A deploy never starts while the diagram has something that can't be deployed. Destroy always may, so infrastructure can be torn down. */
export function ensureDeployable(kind: DeployKind, diagram: Diagram, warnings: readonly TerraformWarning[]): void {
  if (kind !== "deploy") return;
  for (const cloud of CLOUD_IDS) CLOUD_RULES[cloud].ensureWires?.(diagram);
  const blocking = warnings.find((w) => w.blocksDeploy);
  if (blocking) throw new InvalidInput(`Cannot deploy: ${blocking.message}`);
}

export function ensureAwaitingReview<T extends DeployRun>(run: T | null, runId: string): T {
  if (!run || run.id !== runId) throw new Conflict("That run is no longer the latest. Deploy again.");
  if (run.status !== "review") throw new Conflict("That run is not waiting for review.");
  if (changeCount(run.plan) === 0) throw new InvalidInput("The plan has no changes to apply.");
  return run;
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
  return {
    region: deployment?.region || settings?.region || null,
    account: deployment?.account || null,
    gcpRegion: deployment?.gcp?.region ?? settings?.gcp?.region ?? null,
  };
}
