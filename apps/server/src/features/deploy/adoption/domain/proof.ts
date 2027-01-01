import type { AdoptionReason, CloudProvider } from "@bifrost/shared";
import type { JsonRecord } from "#server/features/deploy/check/domain/json.js";
import type { CloudPlaces, ExpectedResource } from "#server/features/deploy/check/domain/model.js";
import { MANAGED_BY_BIFROST, OWNERSHIP_TAGS } from "#server/features/deploy/domain/ownership-tags.js";
import type { StoredRun } from "#server/features/deploy/domain/ports.js";
import { isAlreadyExists, saysAlreadyExists } from "./conflicts.js";
import { isSamePlace, placeOfRun } from "./places.js";
import type { NamedResource } from "./ports.js";

export type Verdict = "adoptable" | "needs_earlier_run" | Extract<AdoptionReason, "other_tool" | "other_project" | "not_proven">;

export interface Ownership {
  cloud: CloudProvider;
  tags: JsonRecord;
  projectId: string;
  slug: string | null;
}

export function judge({ cloud, tags, projectId, slug }: Ownership): Verdict {
  const keys = OWNERSHIP_TAGS[cloud];
  const has = (key: string): boolean => Object.hasOwn(tags, key);
  if (!has(keys.managed)) return "not_proven";
  if (tags[keys.managed] !== MANAGED_BY_BIFROST) return "other_tool";
  if (has(keys.id)) return tags[keys.id] === projectId ? "adoptable" : "other_project";
  if (!has(keys.slug)) return "not_proven";
  return tags[keys.slug] === slug ? "needs_earlier_run" : "other_project";
}

export function isCandidate<C extends CloudProvider>(cloud: C, earlier: StoredRun, currentRunId: string, place: CloudPlaces[C]): boolean {
  if (earlier.id === currentRunId || earlier.kind !== "deploy" || !["failed", "cancelled"].includes(earlier.status) || !earlier.clouds.includes(cloud)) return false;
  const its = placeOfRun(cloud, earlier);
  return its !== null && isSamePlace(cloud, its, place);
}

function conflictsWithoutAddress({ error, adoption, diagnostics }: StoredRun): boolean {
  return adoption === null && error !== null && saysAlreadyExists(error) && !diagnostics.some((d) => d.severity === "error" && d.summary === error);
}

export function provesCreation(earlier: StoredRun, expected: readonly ExpectedResource[], { type, name }: NamedResource): boolean {
  if (conflictsWithoutAddress(earlier)) return false;
  const addresses = expected.filter((e) => e.type === type && e.name === name && !e.prefix).map((e) => e.address);
  return addresses.some((address) => {
    const entry = earlier.plan?.resources.find((r) => r.address === address);
    const tried = (entry?.action === "create" || entry?.action === "replace") && (entry.status === "failed" || entry.status === "running");
    return tried && !earlier.diagnostics.some((d) => d.severity === "error" && isAlreadyExists(d) && (d.address === null || d.address === address));
  });
}
