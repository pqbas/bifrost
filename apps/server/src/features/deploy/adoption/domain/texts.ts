import { adoptedResourceText, CLOUD_PROVIDERS, type AdoptedResource, type AdoptionReason, type AdoptionStatus, type CloudProvider, type PlanSummary } from "@bifrost/shared";
import { CloudCheckFailure } from "#server/features/deploy/check/domain/failures.js";

export type Rejection = { reason: Exclude<AdoptionReason, "unreadable" | "unsafe_plan"> } | { reason: "unreadable"; detail: string };

export const NOTHING_ADOPTED = "Nothing was adopted.";
export const PROVEN = "Bifrost: this project created what is there. Preparing a new plan to adopt it…";

const countText = (resources: readonly AdoptedResource[]): string => `${resources.length} ${resources.length === 1 ? "resource" : "resources"}`;
const listText = (resources: readonly AdoptedResource[]): string => resources.map(adoptedResourceText).join(", ");
const adoptedOf = (resources: readonly AdoptedResource[]): AdoptedResource[] => resources.filter((r) => r.outcome === "adopted");
const fromEarlierRun = (resources: readonly AdoptedResource[]): string => `${countText(resources)} left by an earlier run: ${listText(resources)}`;

function resultText(resources: readonly AdoptedResource[]): string {
  const adopted = adoptedOf(resources);
  return adopted.length ? `Adopted before it stopped: ${listText(adopted)}.` : NOTHING_ADOPTED;
}

export const ADOPTION_MESSAGES: Readonly<Record<Exclude<AdoptionStatus, "rejected">, (resources: readonly AdoptedResource[]) => string>> = {
  checking: () => "Some resources already exist in the cloud. Bifrost is checking whether this project created them.",
  waiting: (r) => `Bifrost will adopt ${fromEarlierRun(r)}. Approve the plan to continue.`,
  adopting: (r) => `Bifrost is adopting ${fromEarlierRun(r)}.`,
  adopted: (r) => `Bifrost adopted ${fromEarlierRun(r)}.`,
  failed: (r) => `The deploy failed while adopting ${listText(r)}. ${resultText(r)} Fix the error and deploy again.`,
  cancelled: (r) => `The adoption was cancelled. ${resultText(r)}`,
  discarded: () => `The plan was discarded. ${NOTHING_ADOPTED}`,
};

const adviceFor = (cloud: string): string => `If you don't need it, delete it in ${cloud}. If you do, change its name in the diagram. Then deploy again.`;

function reasonText(resource: AdoptedResource, rejection: Rejection, place: string): string {
  const it = adoptedResourceText(resource);
  const { label } = CLOUD_PROVIDERS[resource.cloud];
  switch (rejection.reason) {
    case "unsupported_type":
      return `${it} already exists in ${label}, and Bifrost can't adopt that type of resource yet. ${adviceFor(label)}`;
    case "already_tracked":
      return `${it} is already used by another block of this project. Give each block a different name and deploy again.`;
    case "not_found":
      return `${label} says that ${it} already exists, but Bifrost can't find it in ${place}. Wait a minute and deploy again.`;
    case "unreadable":
      return `${it} already exists, but Bifrost could not read its tags in ${label}: ${rejection.detail}. Check your access and deploy again.`;
    case "other_tool":
      return `${it} already exists in ${label} and is managed by another tool, so Bifrost didn't adopt it. ${adviceFor(label)}`;
    case "other_project":
      return `${it} already exists in ${label} and belongs to another Bifrost project, so Bifrost didn't adopt it. ${adviceFor(label)}`;
    case "not_proven":
      return `${it} already exists in ${label}, and Bifrost can't prove that it created it. ${adviceFor(label)}`;
  }
}

export function rejectionText(resources: readonly AdoptedResource[], rejections: ReadonlyMap<string, Rejection>, placeIn: (cloud: CloudProvider) => string): string {
  const reasons = resources.flatMap((r) => {
    const rejection = rejections.get(r.address);
    return rejection ? [reasonText(r, rejection, placeIn(r.cloud))] : [];
  });
  return [...reasons, NOTHING_ADOPTED].join(" ");
}

export function unsafePlanText(resources: readonly AdoptedResource[], { removed, missing }: { removed: readonly string[]; missing: readonly AdoptedResource[] }): string {
  const reason = removed.length
    ? `Adopting ${listText(resources)} would delete or replace ${[...removed].sort().join(", ")}, so Bifrost didn't apply the plan. Review the changes in the diagram and deploy again.`
    : `Terraform could not include ${listText(missing)} in the new plan, so Bifrost didn't apply it. Deploy again.`;
  return `${reason} ${NOTHING_ADOPTED}`;
}

export function unreadableDetail(err: unknown): string {
  const { code, detail } = err instanceof CloudCheckFailure ? err : new CloudCheckFailure("check_failed");
  switch (code) {
    case "tool_missing":
      return `could not run "${detail.binary ?? "the tool of that cloud"}"`;
    case "login_required":
      return "you are not signed in or the session expired";
    case "wrong_account":
      return "the current credentials can't access the place of this deploy";
    case "access_denied":
      return "the current account has no permission to read them";
    case "no_answer":
      return "no answer after 30 seconds";
    case "check_failed":
      return detail.reason ?? "unexpected error";
  }
}

export const checkingLine = (resources: readonly AdoptedResource[]): string =>
  `Bifrost: ${countText(resources)} already in the cloud: ${listText(resources)}. Checking whether this project created what is there…`;

export const newPlanLine = ({ adopt = 0, add, change }: PlanSummary): string => `Bifrost: new plan ready, ${adopt} to adopt, ${add} to create and ${change} to change.`;

export function adoptedLine(resources: readonly AdoptedResource[]): string | null {
  const adopted = adoptedOf(resources);
  return adopted.length ? `Bifrost: adopted ${fromEarlierRun(adopted)}.` : null;
}

export const onlyOnceText = (firstConflict: string): string => `${firstConflict} Bifrost adopts only once per run. Deploy again.`;
