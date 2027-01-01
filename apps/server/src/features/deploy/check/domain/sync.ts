import {
  CLOUD_IDS,
  cloudOfResourceType,
  cloudsOfBlocks,
  cloudsOfResources,
  type BlockSync,
  type CheckedResource,
  type CloudCheckError,
  type CloudProvider,
  type DeployedResource,
  type DeploySync,
  type Diagram,
  type ProjectSync,
  type SyncIssue,
  type SyncState,
} from "@bifrost/shared";
import { configKeyOf } from "#server/features/deploy/domain/addresses.js";
import type { CloudFindings, CloudRecord, DeclaredResource, FoundIssue, FoundOrphan, OwnedExpected, SavedCheck, SavedCloudCheck, SavedTracked } from "./model.js";

type Typed = Pick<DeployedResource, "type">;

export function checkedClouds(record: CloudRecord, tracked: readonly Typed[]): CloudProvider[] {
  const deployed = cloudsOfResources(tracked);
  return CLOUD_IDS.filter((cloud) => record.clouds[cloud] !== undefined || deployed.includes(cloud));
}

const fits = (expected: OwnedExpected, { type, name }: FoundOrphan): boolean =>
  expected.type === type && expected.name !== "" && (expected.prefix ? name.startsWith(expected.name) : name === expected.name);

export function matchOrphan(orphan: FoundOrphan, lists: readonly (readonly OwnedExpected[])[]): OwnedExpected | null {
  for (const list of lists) {
    const candidates = list.filter((e) => fits(e, orphan));
    if (candidates.length) return candidates.length === 1 ? (candidates[0] ?? null) : null;
  }
  return null;
}

export interface MatchedOrphan {
  orphan: FoundOrphan;
  match: OwnedExpected | null;
}

export function issuesOf(
  cloud: CloudProvider,
  { missing, differs }: Pick<CloudFindings, "missing" | "differs">,
  tracked: readonly SavedTracked[],
  declared: readonly DeclaredResource[],
  orphans: readonly MatchedOrphan[],
): FoundIssue[] {
  const ofCloud = <T extends Typed>(resources: readonly T[]): T[] => resources.filter((r) => cloudOfResourceType(r.type) === cloud);
  const issue = (kind: SyncIssue, { address, type, nodeIds }: SavedTracked): FoundIssue => ({ address, type, cloud, issue: kind, nodeIds: [...nodeIds] });
  const gone = new Set(missing);
  const changed = new Set(differs.filter((address) => !gone.has(address)));
  const own = ofCloud(tracked);
  const present = new Set([...own.map((r) => configKeyOf(r.address)), ...orphans.flatMap(({ match }) => match?.address ?? [])]);
  return [
    ...own.filter((r) => gone.has(r.address)).map((r) => issue("missing", r)),
    ...own.filter((r) => changed.has(r.address)).map((r) => issue("differs", r)),
    ...orphans.map(({ orphan, match }) => issue("outside_state", match ?? { address: orphan.id, type: orphan.type, nodeIds: [] })),
    ...ofCloud(declared).filter((r) => !present.has(r.address)).map((r) => issue("partial", r)),
  ];
}

export type CloudOutcome = { cloud: CloudProvider } & ({ error: CloudCheckError } | { error: null; tracked: SavedTracked[]; issues: FoundIssue[] });

export function savedAfter(previous: SavedCheck | null, outcomes: readonly CloudOutcome[], at: string): SavedCheck {
  const clouds = outcomes.map((o): [CloudProvider, SavedCloudCheck] => [
    o.cloud,
    o.error
      ? { checkedAt: previous?.clouds[o.cloud]?.checkedAt ?? null, attemptedAt: at, error: o.error, tracked: [], issues: [] }
      : { checkedAt: at, attemptedAt: at, error: null, tracked: o.tracked, issues: o.issues },
  ]);
  return { checkedAt: outcomes.every((o) => !o.error) ? at : (previous?.checkedAt ?? null), clouds: Object.fromEntries(clouds) };
}

const NEVER_STARTED: ProjectSync = { state: "not_deployed", checking: false, checkedAt: null, clouds: [] };

const byAddress = (a: CheckedResource, b: CheckedResource): number => (a.address < b.address ? -1 : a.address > b.address ? 1 : 0);
const shown = ({ address, type, cloud, issue }: FoundIssue): CheckedResource => ({ address, type, cloud, issue });

function blockState(issues: ReadonlySet<SyncIssue>, isTracked: boolean): SyncState {
  if (issues.has("missing")) return "missing";
  if (issues.has("outside_state")) return "outside_state";
  if (!isTracked) return "not_deployed";
  return issues.has("differs") || issues.has("partial") ? "differs" : "synced";
}

const WORST_FIRST: readonly SyncState[] = ["missing", "outside_state", "differs", "synced"];

function projectState(blocks: readonly BlockSync[], others: readonly CheckedResource[], isTracked: boolean): SyncState {
  const found = new Set([...blocks.map((b) => b.state), ...others.map((r): SyncState => (r.issue === "partial" ? "differs" : r.issue))]);
  return WORST_FIRST.find((state) => found.has(state)) ?? (isTracked ? "synced" : "not_deployed");
}

export interface SyncInput {
  record: CloudRecord | null;
  saved: SavedCheck | null;
  diagram: Pick<Diagram, "nodes" | "edges">;
  deployed: readonly Pick<DeployedResource, "type" | "nodeIds">[];
  checking: boolean;
}

export function deploySync({ record, saved, diagram, deployed, checking }: SyncInput): DeploySync {
  if (!record) return { ...NEVER_STARTED, clouds: [], blocks: diagram.nodes.map((n) => ({ nodeId: n.id, state: "not_deployed", resources: [] })), others: [] };

  const ids = checkedClouds(record, deployed);
  const results = ids.flatMap((cloud) => saved?.clouds[cloud] ?? []);
  const clouds = ids.map((cloud) => {
    const { checkedAt = null, attemptedAt = null, error = null } = saved?.clouds[cloud] ?? {};
    return { cloud, checkedAt, attemptedAt, error };
  });
  const unknown = new Set(clouds.filter((c) => c.error || !c.checkedAt).map((c) => c.cloud));
  const answered = results.filter((r) => !r.error);
  const tracked = answered.flatMap((r) => r.tracked);
  const issues = answered.flatMap((r) => r.issues).sort(byAddress);

  const cloudsOf = cloudsOfBlocks(diagram, [...deployed, ...tracked]);
  const trackedNodes = new Set(tracked.flatMap((r) => r.nodeIds));
  const blocks = diagram.nodes.map(({ id }): BlockSync => {
    if (cloudsOf.get(id)?.some((cloud) => unknown.has(cloud))) return { nodeId: id, state: null, resources: [] };
    const own = issues.filter((i) => i.nodeIds.includes(id));
    const state = blockState(new Set(own.map((i) => i.issue)), trackedNodes.has(id));
    return { nodeId: id, state, resources: own.map(shown) };
  });
  const drawn = new Set(diagram.nodes.map((n) => n.id));
  const others = issues.filter((i) => !i.nodeIds.some((id) => drawn.has(id))).map(shown);
  return { state: unknown.size ? null : projectState(blocks, others, tracked.length > 0), checking, checkedAt: saved?.checkedAt ?? null, clouds, blocks, others };
}

export const projectSync = ({ state, checking, checkedAt, clouds }: DeploySync): ProjectSync => ({ state, checking, checkedAt, clouds });
