import { BLOCKS, BLOCK_KINDS, BLOCK_DEFINITIONS, type BlockKind } from "./blocks.js";
import type { BlockWiring, ConnectionKind } from "./blocks/kind.js";
import type { KindsWhere } from "./blocks/registry.js";
import type { Diagram, DiagramEdge, DiagramNode } from "./diagram.js";
import { blockLabel } from "./naming.js";
import type { BlockProperties } from "./properties.js";

export type { ConnectionKind } from "./blocks/kind.js";

const wiringOf = (kind: BlockKind): BlockWiring<BlockProperties> => BLOCK_DEFINITIONS[kind].wiring as BlockWiring<BlockProperties>;

export type ComputeKind = KindsWhere<{ wiring: { compute: true } }>;
export const COMPUTE_KINDS = BLOCK_KINDS.filter((k) => wiringOf(k).compute === true) as ComputeKind[];
export const isCompute = (kind: BlockKind): kind is ComputeKind => (COMPUTE_KINDS as readonly BlockKind[]).includes(kind);

export type AccessTarget = KindsWhere<{ wiring: { accessTarget: true } }>;
export const ACCESS_TARGETS = BLOCK_KINDS.filter((k) => wiringOf(k).accessTarget === true) as AccessTarget[];

type Pair = `${BlockKind}->${BlockKind}`;

const SUPPORTED: Partial<Record<Pair, ConnectionKind>> = {};
for (const from of BLOCK_KINDS)
  for (const [to, kind] of Object.entries(wiringOf(from).targets ?? {})) SUPPORTED[`${from}->${to as BlockKind}`] = kind;
for (const from of COMPUTE_KINDS) for (const to of ACCESS_TARGETS) SUPPORTED[`${from}->${to}`] = "access";

export const allowedTargets = (from: BlockKind): BlockKind[] => BLOCK_KINDS.filter((to) => SUPPORTED[`${from}->${to}`] !== undefined);

export interface ConnectionEnd {
  id: string;
  kind: BlockKind;
  properties?: BlockProperties | undefined;
}

export type ConnectionCheck = { ok: true; kind: ConnectionKind } | { ok: false; reason: string };

function whyUnsupported(from: ConnectionEnd, to: ConnectionEnd): string {
  const reason = wiringOf(to.kind).receiveReason ?? wiringOf(from.kind).sendReason;
  if (reason) return reason;
  if (isCompute(from.kind) && isCompute(to.kind)) return `Para llamar a ${BLOCKS[to.kind].label} pon un Load Balancer delante.`;
  return "Esta conexión todavía no tiene un equivalente en AWS.";
}

function whyRejected(kind: ConnectionKind, to: ConnectionEnd): string | null {
  const properties = to.properties?.kind === to.kind ? to.properties : undefined;
  return wiringOf(to.kind).rejectIncoming?.(kind, properties) ?? null;
}

export function checkConnection(from: ConnectionEnd, to: ConnectionEnd): ConnectionCheck {
  if (from.id === to.id) return { ok: false, reason: "Un bloque no puede conectarse consigo mismo." };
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
