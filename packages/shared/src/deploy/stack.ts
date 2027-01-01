import type { ChangeAction, DeployKind, RunStatus, StepId } from "../deploy.js";

export type StackState = "deployed" | "partially_deployed" | "not_deployed" | "in_progress";
export type MissingStep = Extract<StepId, "apply" | "outputs" | "keys">;

export interface StackRun {
  id: string;
  kind: DeployKind;
  status: RunStatus;
}

export interface MissingBlock {
  nodeId: string;
  name: string;
}

export interface MissingResource {
  address: string;
  type: string;
  action: ChangeAction;
  blocks: MissingBlock[];
}

export interface MissingWork {
  known: boolean;
  resources: MissingResource[];
  steps: MissingStep[];
}

export interface ProjectStack {
  state: StackState;
  resources: number;
  run: StackRun | null;
  missing: MissingWork;
}

export const NOTHING_MISSING: MissingWork = { known: true, resources: [], steps: [] };
export const UNKNOWN_MISSING: MissingWork = { known: false, resources: [], steps: [] };
export const NOT_DEPLOYED_STACK: ProjectStack = { state: "not_deployed", resources: 0, run: null, missing: NOTHING_MISSING };

export type StackTone = "ok" | "warn" | "run" | "idle";
export const STACK_TONE: Readonly<Record<StackState, StackTone>> = { deployed: "ok", partially_deployed: "warn", in_progress: "run", not_deployed: "idle" };

const STEP_TITLES: Readonly<Record<StepId, (kind: DeployKind) => string>> = {
  prepare: () => "Prepare",
  init: () => "terraform init",
  validate: () => "terraform validate",
  plan: (k) => (k === "destroy" ? "terraform plan -destroy" : "terraform plan"),
  review: () => "Plan review",
  apply: (k) => (k === "destroy" ? "terraform destroy" : "terraform apply"),
  outputs: (k) => (k === "destroy" ? "Read state" : "Read outputs"),
  keys: () => "Store API keys",
};

export const stepTitle = (id: StepId, kind: DeployKind): string => STEP_TITLES[id](kind);

const kindOf = ({ run }: ProjectStack): DeployKind => run?.kind ?? "deploy";

const STATE_TEXT: Readonly<Record<StackState, (kind: DeployKind) => string>> = {
  deployed: () => "Deployed",
  partially_deployed: () => "Partially deployed",
  not_deployed: () => "Not deployed",
  in_progress: (k) => (k === "destroy" ? "Destroying" : "Deploying"),
};

export const stackStateText = (stack: ProjectStack): string => STATE_TEXT[stack.state](kindOf(stack));

export function missingSummary(stack: ProjectStack): string | null {
  if (stack.state !== "partially_deployed") return null;
  const { known, resources, steps } = stack.missing;
  if (!known) return "missing items unknown";
  const kind = kindOf(stack);
  if (resources.length) return `${resources.length} ${resources.length === 1 ? "resource" : "resources"} ${kind === "destroy" ? "left to delete" : "missing"}`;
  return `${steps.map((s) => stepTitle(s, kind)).join(", ")} not finished`;
}

const REASONS: Readonly<Partial<Record<RunStatus, string>>> = {
  failed: "failed before finishing",
  cancelled: "was cancelled before finishing",
  discarded: "was discarded before finishing",
  review: "is waiting for approval to finish",
};

export function partialReason({ state, run }: ProjectStack): string | null {
  const ending = state === "partially_deployed" && run ? REASONS[run.status] : undefined;
  return run && ending ? `The last ${run.kind} that touched the cloud ${ending}.` : null;
}

const LEFT: Readonly<Record<ChangeAction, string>> = {
  create: "not created",
  update: "not updated",
  delete: "not deleted",
  replace: "not replaced",
  adopt: "not adopted",
};

export interface BlockFormat {
  block: (block: MissingBlock) => string;
  separator: string;
}

export interface MissingItem {
  text: string;
  address?: string;
  step?: MissingStep;
}

export function missingItems(stack: ProjectStack, { block, separator }: BlockFormat): MissingItem[] {
  if (stack.state !== "partially_deployed") return [];
  const { known, resources, steps } = stack.missing;
  if (!known) return [{ text: "Bifrost can't tell what is missing from its records." }];
  return [
    ...resources.map(({ address, action, blocks }) => ({
      address,
      text: `${address}${blocks.length ? ` (${blocks.map(block).join(separator)})` : ""}: ${LEFT[action]}`,
    })),
    ...steps.map((step) => ({ step, text: `${stepTitle(step, kindOf(stack))}: not finished` })),
  ];
}

export interface LastRunNote {
  text: string;
  tone: "danger" | "warn";
}

const LAST_RUN: Readonly<Partial<Record<RunStatus, { ending: string; tone: LastRunNote["tone"] }>>> = {
  failed: { ending: "failed", tone: "danger" },
  cancelled: { ending: "was cancelled", tone: "warn" },
  review: { ending: "is waiting for approval", tone: "warn" },
};

export function lastRunNote({ state }: ProjectStack, last: Pick<StackRun, "kind" | "status"> | null): LastRunNote | null {
  const note = state === "in_progress" || !last ? undefined : LAST_RUN[last.status];
  return last && note ? { text: `Last ${last.kind} ${note.ending}`, tone: note.tone } : null;
}
