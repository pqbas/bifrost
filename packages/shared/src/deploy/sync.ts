import { cloudOfKind, cloudOfResourceType, externalServiceClouds } from "../clouds.js";
import type { DeployedResource } from "../deploy.js";
import type { Diagram } from "../diagram.js";
import { CLOUD_IDS, type CloudProvider } from "../providers.js";

export type SyncState = "missing" | "outside_state" | "differs" | "synced" | "not_deployed";

export type SyncIssue = "missing" | "outside_state" | "differs" | "partial";

export type CloudCheckCode = "tool_missing" | "login_required" | "wrong_account" | "access_denied" | "no_answer" | "check_failed";

export interface CloudCheckError {
  code: CloudCheckCode;
  message: string;
}

export interface CloudCheck {
  cloud: CloudProvider;
  checkedAt: string | null;
  attemptedAt: string | null;
  error: CloudCheckError | null;
}

export interface ProjectSync {
  state: SyncState | null;
  checking: boolean;
  checkedAt: string | null;
  clouds: CloudCheck[];
}

export interface CheckedResource {
  address: string;
  type: string;
  cloud: CloudProvider;
  issue: SyncIssue;
}

export interface BlockSync {
  nodeId: string;
  state: SyncState | null;
  resources: CheckedResource[];
}

export interface DeploySync extends ProjectSync {
  blocks: BlockSync[];
  others: CheckedResource[];
}

export type SyncMark = SyncState | "unchecked" | "pending";

export const SYNC_TEXT: Readonly<Record<SyncMark, string>> = {
  synced: "Synced",
  differs: "With differences",
  outside_state: "Exists in the cloud, outside the state",
  missing: "Missing",
  not_deployed: "Not deployed",
  unchecked: "Could not be checked",
  pending: "Not checked yet",
};

export const SYNC_MARKS = Object.keys(SYNC_TEXT) as SyncMark[];

export const syncMark = (state: SyncState | null, clouds: readonly CloudCheck[]): SyncMark => state ?? (clouds.some((c) => c.error) ? "unchecked" : "pending");

export const issueText = (issue: SyncIssue): string => SYNC_TEXT[issue === "partial" ? "differs" : issue];

type OwnedResource = Pick<DeployedResource, "type" | "nodeIds">;

export function cloudsOfBlocks(diagram: Pick<Diagram, "nodes" | "edges">, resources: readonly OwnedResource[]): Map<string, CloudProvider[]> {
  const external = externalServiceClouds(diagram);
  const deployed = new Map<string, Set<CloudProvider>>();
  for (const { type, nodeIds } of resources) {
    const cloud = cloudOfResourceType(type);
    if (cloud) for (const id of nodeIds) deployed.set(id, (deployed.get(id) ?? new Set()).add(cloud));
  }
  return new Map(
    diagram.nodes.map((node) => {
      const own = cloudOfKind(node.kind);
      const clouds = new Set([...(own ? [own] : (external.get(node.id) ?? [])), ...(deployed.get(node.id) ?? [])]);
      return [node.id, CLOUD_IDS.filter((c) => clouds.has(c))];
    }),
  );
}

export function blockMarks(sync: DeploySync, diagram: Pick<Diagram, "nodes" | "edges">, resources: readonly OwnedResource[]): Map<string, SyncMark> {
  const cloudsOf = cloudsOfBlocks(diagram, resources);
  return new Map(
    sync.blocks.map(({ nodeId, state }) => {
      const clouds = cloudsOf.get(nodeId) ?? [];
      return [nodeId, syncMark(state, sync.clouds.filter((c) => clouds.includes(c.cloud)))];
    }),
  );
}
