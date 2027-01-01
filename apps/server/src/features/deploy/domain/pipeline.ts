import { DEFAULT_PROVIDER, type DeployKind, type DeployRun, type PlanSummary, type RunStatus, type RunStep, type StepId, type StepStatus } from "@bifrost/shared";

export const PLAN_FILE = "plan.tfplan";
export const CANCELLED = "Cancelled by the user.";
export const INTERRUPTED = "Interrupted: the server stopped during the operation. Check the log and deploy again.";

const DEPLOY_STEPS: StepId[] = ["prepare", "init", "validate", "plan", "review", "apply", "outputs", "keys"];
const DESTROY_STEPS: StepId[] = ["prepare", "init", "plan", "review", "apply", "outputs"];

const FINAL: StepStatus[] = ["succeeded", "failed", "skipped", "cancelled"];

export function stepsFor(kind: DeployKind, reviewPlan: boolean, storeKeys = false): RunStep[] {
  return (kind === "deploy" ? DEPLOY_STEPS : DESTROY_STEPS)
    .filter((id) => (id !== "review" || reviewPlan) && (id !== "keys" || storeKeys))
    .map((id) => ({ id, status: "pending", startedAt: null, finishedAt: null }));
}

export function withStep(steps: RunStep[], id: StepId, status: StepStatus, at: string): RunStep[] {
  return steps.map((s) => {
    if (s.id !== id) return s;
    const startedAt = s.startedAt ?? (status === "running" || status === "waiting" || FINAL.includes(status) ? at : null);
    return { ...s, status, startedAt: status === "skipped" ? s.startedAt : startedAt, finishedAt: FINAL.includes(status) ? at : null };
  });
}

export function closeOpenSteps(steps: RunStep[], current: StepStatus, at: string): RunStep[] {
  return steps.map((s) => {
    if (s.status === "running" || s.status === "waiting") return { ...s, status: current, finishedAt: at };
    if (s.status === "pending") return { ...s, status: "skipped" };
    return s;
  });
}

export const hasStep = (run: DeployRun, id: StepId): boolean => run.steps.some((s) => s.id === id);

export const runningStep = (run: DeployRun): StepId | null => run.steps.find((s) => s.status === "running" || s.status === "waiting")?.id ?? null;

const LEGACY_STATUS: Record<string, RunStatus> = {
  planning: "running",
  applying: "running",
  planned: "discarded",
  applied: "succeeded",
};

const RUN_STATUSES: RunStatus[] = ["running", "review", "succeeded", "failed", "cancelled", "discarded"];

export function normalizeRun<T extends DeployRun>(raw: T): T & { stepsFilledIn?: true } {
  const status = RUN_STATUSES.includes(raw.status) ? raw.status : (LEGACY_STATUS[raw.status as string] ?? "failed");
  const steps = Array.isArray(raw.steps) ? { steps: raw.steps } : { steps: legacySteps(raw.kind, status, raw.updatedAt), stepsFilledIn: true as const };
  return {
    ...raw,
    status,
    ...steps,
    plan: normalizePlan(raw.plan),
    finishedAt: raw.finishedAt ?? null,
    outputs: Array.isArray(raw.outputs) ? raw.outputs : [],
    // Runs written before Google Cloud have neither field and were all for the default cloud.
    clouds: Array.isArray(raw.clouds) ? raw.clouds : [DEFAULT_PROVIDER],
    gcp: raw.gcp ?? null,
    adoption: raw.adoption ?? null,
  };
}

const normalizePlan = (plan: PlanSummary | null | undefined): PlanSummary | null =>
  plan ? { ...plan, resources: plan.resources.map((r) => ({ ...r, status: r.status ?? null, nodeIds: r.nodeIds ?? [], edgeIds: r.edgeIds ?? [] })) } : null;

function legacySteps(kind: DeployKind, status: RunStatus, at: string): RunStep[] {
  const done: StepStatus = status === "succeeded" ? "succeeded" : "skipped";
  return stepsFor(kind, false).map((s) => ({ ...s, status: done, startedAt: done === "succeeded" ? at : null, finishedAt: at }));
}
