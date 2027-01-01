import { BLOCKS, BLOCK_KINDS, BLOCK_DEFINITIONS, type BlockKind } from "./blocks.js";
import type { ConnectionKind } from "./blocks/kind.js";
import { completeDefinition, type BlockDefinitions } from "./blocks/registry.js";
import { awsRefusal } from "./connections/aws/refusals.js";
import { googleRefusal } from "./connections/google/refusals.js";
import type { RefusalReason, WireRules } from "./connections/refusal.js";
import type { Diagram, DiagramEdge, DiagramNode } from "./diagram.js";
import { blockLabel } from "./naming.js";
import { CLOUD_PROVIDERS, type CloudProvider } from "./providers.js";
import type { BlockProperties } from "./properties.js";

export type { AwsConnectionKind } from "./blocks/aws/contract.js";
export type { GoogleConnectionKind } from "./blocks/google/contract.js";
export type { ConnectionKind } from "./blocks/kind.js";
export { ACCESS_TARGETS, COMPUTE_KINDS, isCompute, type AccessTarget, type ComputeKind } from "./connections/aws/compute.js";

type Only<T extends Allowed, Allowed> = T;
type WiredKind = Only<{ [K in BlockKind]: keyof BlockDefinitions[K]["wiring"]["targets"] }[BlockKind], BlockKind>;

type Pair = `${BlockKind}->${BlockKind}`;

const SUPPORTED: Partial<Record<Pair, ConnectionKind>> = {};
for (const from of BLOCK_KINDS)
  for (const [to, kind] of Object.entries(completeDefinition(from).wiring.targets)) SUPPORTED[`${from}->${to as WiredKind}`] = kind;

export const allowedTargets = (from: BlockKind): BlockKind[] => BLOCK_KINDS.filter((to) => SUPPORTED[`${from}->${to}`] !== undefined);

const cloudOf = (kind: BlockKind): CloudProvider | null => BLOCK_DEFINITIONS[kind].provider;

const orList = (kinds: readonly BlockKind[]): string => {
  const labels = kinds.map((k) => BLOCKS[k].label);
  const last = labels.pop() ?? "";
  return labels.length ? `${labels.join(", ")} or ${last}` : last;
};

export interface ConnectionEnd {
  id: string;
  kind: BlockKind;
  properties?: BlockProperties | undefined;
}

export type ConnectionCheck = { ok: true; kind: ConnectionKind } | { ok: false; reason: string };

const REFUSALS: Readonly<Record<CloudProvider, RefusalReason>> = {
  aws: (from, to, rules) => awsRefusal(from, to, rules),
  gcp: (from, to, rules) => googleRefusal(from, to, rules),
};

const wireRulesOf = (cloud: CloudProvider): WireRules => ({
  labelOf: (kind) => BLOCKS[kind].label,
  belongsToCloud: (kind) => cloudOf(kind) !== null,
  allowedTargets,
  allowedSources: (to) => BLOCK_KINDS.filter((from) => cloudOf(from) === cloud && SUPPORTED[`${from}->${to}`] !== undefined),
  orList,
});

function whyUnsupported({ kind: from }: ConnectionEnd, { kind: to }: ConnectionEnd): string {
  const [fromCloud, toCloud] = [cloudOf(from), cloudOf(to)];
  if (fromCloud && toCloud && fromCloud !== toCloud)
    return `${BLOCKS[from].label} is in ${CLOUD_PROVIDERS[fromCloud].label} and ${BLOCKS[to].label} is in ${CLOUD_PROVIDERS[toCloud].label}. Blocks in different clouds can't be connected.`;
  const cloud = fromCloud ?? toCloud;
  if (!cloud) return `${BLOCKS[from].label} doesn't call other services. Draw the arrow to it from a block that runs code.`;
  return REFUSALS[cloud](from, to, wireRulesOf(cloud));
}

function whyRejected(kind: ConnectionKind, to: ConnectionEnd): string | null {
  const properties = to.properties?.kind === to.kind ? to.properties : undefined;
  return completeDefinition(to.kind).wiring.rejectIncoming(kind, properties);
}

export function checkConnection(from: ConnectionEnd, to: ConnectionEnd): ConnectionCheck {
  if (from.id === to.id) return { ok: false, reason: "A block can't connect to itself." };
  const kind = SUPPORTED[`${from.kind}->${to.kind}`];
  if (!kind) return { ok: false, reason: whyUnsupported(from, to) };
  const problem = whyRejected(kind, to);
  return problem ? { ok: false, reason: problem } : { ok: true, kind };
}

export interface InvalidConnection {
  edge: DiagramEdge;
  arrow: string;
  reason: string;
}

export function invalidConnections(diagram: Pick<Diagram, "nodes" | "edges">): InvalidConnection[] {
  const byId = new Map(diagram.nodes.map((n) => [n.id, n]));
  const nameOf = (n: DiagramNode): string => `${BLOCKS[n.kind].label} "${blockLabel(n)}"`;
  return diagram.edges.flatMap((edge) => {
    const from = byId.get(edge.source);
    const to = byId.get(edge.target);
    if (!from || !to) return [];
    const check = checkConnection(from, to);
    return check.ok ? [] : [{ edge, arrow: `${nameOf(from)} -> ${nameOf(to)}`, reason: check.reason }];
  });
}
