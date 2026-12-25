import type { DeployKind, DeployRun, RunStatus, RunStep, StepId, StepStatus } from "@bifrost/shared";

const DEPLOY_STEPS: StepId[] = ["prepare", "init", "validate", "plan", "review", "apply", "outputs"];
const DESTROY_STEPS: StepId[] = ["prepare", "init", "plan", "review", "apply", "outputs"];

const FINAL: StepStatus[] = ["succeeded", "failed", "skipped", "cancelled"];

export function stepsFor(kind: DeployKind, reviewPlan: boolean): RunStep[] {
  return (kind === "deploy" ? DEPLOY_STEPS : DESTROY_STEPS)
    .filter((id) => id !== "review" || reviewPlan)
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

export function normalizeRun<T extends DeployRun>(raw: T): T {
  const status = RUN_STATUSES.includes(raw.status) ? raw.status : (LEGACY_STATUS[raw.status as string] ?? "failed");
  const steps = Array.isArray(raw.steps) ? raw.steps : legacySteps(raw.kind, status, raw.updatedAt);
  return { ...raw, status, steps, finishedAt: raw.finishedAt ?? null, outputs: Array.isArray(raw.outputs) ? raw.outputs : [] };
}

function legacySteps(kind: DeployKind, status: RunStatus, at: string): RunStep[] {
  const done: StepStatus = status === "succeeded" ? "succeeded" : "skipped";
  return stepsFor(kind, false).map((s) => ({ ...s, status: done, startedAt: done === "succeeded" ? at : null, finishedAt: at }));
}
