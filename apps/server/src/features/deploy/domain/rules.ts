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
    throw new Conflict(`Hay recursos desplegados en ${deployment.region}. Destrúyelos antes de cambiar de región.`);
}

/** A deploy never starts while the diagram has wires with no AWS equivalent. Destroy always may, so infrastructure can be torn down. */
export function ensureDeployable(kind: DeployKind, diagram: Diagram): void {
  if (kind !== "deploy") return;
  const invalid = invalidConnections(diagram);
  const first = invalid[0];
  if (!first) return;
  const problem =
    invalid.length === 1
      ? "una conexión que no existe en AWS. Corrígela o bórrala"
      : `${invalid.length} conexiones que no existen en AWS. Corrígelas o bórralas`;
  throw new InvalidInput(`No se puede desplegar: el diagrama tiene ${problem} en el lienzo y vuelve a desplegar. ${first.arrow}: ${first.reason}`);
}

export function ensureSameAccount(deployment: Deployment | null, account: string): void {
  if (hasResources(deployment) && deployment && deployment.account !== account)
    throw new Conflict(
      `El perfil apunta a la cuenta ${maskAccount(account)}, pero los recursos de este proyecto están en la cuenta ${maskAccount(deployment.account)}. Elige un perfil de esa cuenta.`,
    );
}

export function ensureConfirmedAccount(confirmed: string, account: string): void {
  if (confirmed !== account)
    throw new Conflict(`Confirmaste la cuenta ${maskAccount(confirmed)}, pero el perfil ahora apunta a ${maskAccount(account)}. Vuelve a desplegar para confirmar.`);
}

export function ensureAwaitingReview<T extends DeployRun>(run: T | null, runId: string): T {
  if (!run || run.id !== runId) throw new Conflict("Esa ejecución ya no es la última. Vuelve a desplegar.");
  if (run.status !== "review") throw new Conflict("Esa ejecución no está esperando revisión.");
  if (changeCount(run.plan) === 0) throw new InvalidInput("El plan no tiene cambios que aplicar.");
  return run;
}

export function ensureAccountUnchanged(run: DeployRun, account: string): void {
  if (run.account !== account)
    throw new Conflict(`El perfil ${run.profile} ahora apunta a la cuenta ${maskAccount(account)}, no a ${maskAccount(run.account)}. Vuelve a desplegar.`);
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
