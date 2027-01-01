import type { AdoptedResource, AdoptionReason, AdoptionStatus, DeployRun, PlannedResource, PlanSummary, RunAdoption } from "@bifrost/shared";
import { countedPlan } from "#server/features/deploy/domain/terraform-json.js";
import { ADOPTION_MESSAGES } from "./texts.js";

export type ConflictingResource = Omit<AdoptedResource, "outcome" | "reason">;

const OPEN: ReadonlySet<AdoptionStatus> = new Set(["checking", "waiting", "adopting"]);

const moved = (status: keyof typeof ADOPTION_MESSAGES, resources: AdoptedResource[]): RunAdoption => ({ status, message: ADOPTION_MESSAGES[status](resources), resources });

const withOutcome = (resources: readonly AdoptedResource[], outcomeOf: (r: AdoptedResource) => AdoptedResource["outcome"]): AdoptedResource[] =>
  resources.map((r) => ({ ...r, outcome: outcomeOf(r) }));

export const isOpen = (adoption: RunAdoption | null): adoption is RunAdoption => adoption !== null && OPEN.has(adoption.status);

export const opened = (resources: readonly ConflictingResource[]): RunAdoption =>
  moved("checking", resources.map((r) => ({ ...r, outcome: "pending", reason: null })));

export const checkedAgain = ({ resources }: RunAdoption): RunAdoption => moved("checking", resources);
export const waiting = ({ resources }: RunAdoption): RunAdoption => moved("waiting", resources);
export const adopting = ({ resources }: RunAdoption): RunAdoption => moved("adopting", resources);
export const adopted = ({ resources }: RunAdoption): RunAdoption => moved("adopted", withOutcome(resources, () => "adopted"));

export const rejected = ({ resources }: RunAdoption, message: string, reasonOf: (address: string) => AdoptionReason | null): RunAdoption => ({
  status: "rejected",
  message,
  resources: resources.map((r) => ({ ...r, outcome: "not_adopted", reason: reasonOf(r.address) })),
});

export const discarded = (adoption: RunAdoption | null): RunAdoption | null =>
  isOpen(adoption) ? moved("discarded", withOutcome(adoption.resources, () => "not_adopted")) : adoption;

const isAdoptedEntry = (entry: PlannedResource, inState: ReadonlySet<string>): boolean => entry.action === "adopt" && inState.has(entry.address);

export function closed(run: Pick<DeployRun, "adoption" | "plan">, status: "failed" | "cancelled", inState: ReadonlySet<string>): Pick<DeployRun, "adoption" | "plan"> {
  const { adoption, plan } = run;
  if (!isOpen(adoption)) return { adoption, plan };
  return {
    adoption: moved(status, withOutcome(adoption.resources, (r) => (inState.has(r.address) ? "adopted" : "not_adopted"))),
    plan: plan && { ...plan, resources: plan.resources.map((r) => (isAdoptedEntry(r, inState) ? { ...r, status: "done" } : r)) },
  };
}

export function retriedPlan(first: PlanSummary | null, next: PlanSummary): PlanSummary {
  const again = new Set(next.resources.map((r) => r.address));
  const finished = (first?.resources ?? []).filter((r) => r.status === "done" && !again.has(r.address));
  return countedPlan([...finished, ...next.resources]);
}
