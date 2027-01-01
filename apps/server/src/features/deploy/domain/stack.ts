import {
  blockLabel,
  NOTHING_MISSING,
  UNKNOWN_MISSING,
  type Diagram,
  type MissingResource,
  type MissingStep,
  type MissingWork,
  type PlannedResource,
  type ProjectStack,
  type StackRun,
  type StepId,
} from "@bifrost/shared";
import type { RunHistory, StoredRun } from "./ports.js";

type Nodes = Diagram["nodes"];

export interface StackInput {
  resources: number;
  busy: boolean;
  current: StoredRun | null;
  history: RunHistory;
  nodes: Nodes;
}

export interface Deciding {
  run: StoredRun | null;
  overriddenByUnreadable: string | null;
}

const LATE_STEPS: readonly MissingStep[] = ["apply", "outputs", "keys"];

const ascending = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const started = (run: StoredRun, id: StepId): boolean => run.steps.some((s) => s.id === id && s.status !== "skipped" && Boolean(s.startedAt));
const interruptedIfRunning = (run: StoredRun): StoredRun => (run.status === "running" ? { ...run, status: "failed" } : run);

export function touchedCloud(run: StoredRun): boolean {
  if (run.status === "succeeded") return true;
  if (run.stepsFilledIn) return (run.status === "failed" || run.status === "cancelled") && run.plan !== null;
  return started(run, "apply") || started(run, "keys");
}

export function decidingRun({ runs, unreadable }: RunHistory, current: StoredRun | null): Deciding {
  const others = runs.filter((r) => r.id !== current?.id).map(interruptedIfRunning);
  const ended = current && current.status !== "running" ? [current, ...others] : others;
  const run = ended.filter(touchedCloud).sort((a, b) => ascending(b.id, a.id))[0] ?? null;
  const newestUnreadable = unreadable.filter((id) => id !== current?.id).sort(ascending).at(-1) ?? null;
  return { run, overriddenByUnreadable: newestUnreadable !== null && (!run || newestUnreadable > run.id) ? newestUnreadable : null };
}

export function runsToKeep(history: RunHistory, current: StoredRun | null): string[] {
  const { run, overriddenByUnreadable } = decidingRun(history, current);
  return [...(run ? [run.id] : []), ...(overriddenByUnreadable !== null ? [overriddenByUnreadable] : [])];
}

const publicRun = (run: StoredRun | null): StackRun | null => run && { id: run.id, kind: run.kind, status: run.status };

const missingResources = (left: readonly PlannedResource[], nodes: Nodes): MissingResource[] =>
  left
    .map(({ address, type, action, nodeIds }) => ({
      address,
      type,
      action,
      blocks: nodes.filter((n) => nodeIds.includes(n.id)).map((n) => ({ nodeId: n.id, name: blockLabel(n) })),
    }))
    .sort((a, b) => ascending(a.address, b.address));

function missingOf(run: StoredRun, nodes: Nodes): MissingWork {
  if (!run.plan || (run.kind === "destroy" && run.status === "succeeded")) return UNKNOWN_MISSING;
  const planned = run.plan.resources;
  const left = planned.filter((r) => r.status !== "done");
  if (left.length) {
    const tellsProgress = run.adoption !== null || planned.some((r) => r.status !== null);
    return tellsProgress ? { ...NOTHING_MISSING, resources: missingResources(left, nodes) } : UNKNOWN_MISSING;
  }
  if (run.stepsFilledIn) return UNKNOWN_MISSING;
  const steps = LATE_STEPS.filter((id) => (id !== "apply" || planned.length > 0) && run.steps.some((s) => s.id === id && s.status !== "succeeded"));
  return steps.length ? { ...NOTHING_MISSING, steps } : UNKNOWN_MISSING;
}

export function projectStack({ resources, busy, current, history, nodes }: StackInput): ProjectStack {
  if (busy && current?.status !== "review")
    return { state: "in_progress", resources, run: current?.status === "running" ? publicRun(current) : null, missing: NOTHING_MISSING };
  const { run, overriddenByUnreadable } = decidingRun(history, current);
  if (resources === 0) return { state: "not_deployed", resources, run: publicRun(run), missing: NOTHING_MISSING };
  if (overriddenByUnreadable !== null) return { state: "partially_deployed", resources, run: null, missing: UNKNOWN_MISSING };
  if (run?.kind === "deploy" && run.status === "succeeded") return { state: "deployed", resources, run: publicRun(run), missing: NOTHING_MISSING };
  return { state: "partially_deployed", resources, run: publicRun(run), missing: run ? missingOf(run, nodes) : UNKNOWN_MISSING };
}
