import { BLOCKS, checkConnection, type DiagramEdge } from "@bifrost/shared";
import type { Connection, NamedNode, Rejection } from "./model.js";

const arrowOf = (from: NamedNode, to: NamedNode): string => `${BLOCKS[from.kind].label} "${from.label}" -> ${BLOCKS[to.kind].label} "${to.label}"`;

export function classifyEdges(nodes: NamedNode[], edges: DiagramEdge[]): { connections: Connection[]; rejections: Rejection[] } {
  const byId = new Map(nodes.map((n) => [n.node.id, n]));
  const connections = new Map<string, Connection>();
  const rejections: Rejection[] = [];
  for (const edge of edges) {
    const from = byId.get(edge.source);
    const to = byId.get(edge.target);
    if (!from || !to) continue;
    const check = checkConnection(from.node, to.node);
    if (!check.ok) {
      rejections.push({ message: `${arrowOf(from, to)}: ${check.reason}`, nodeIds: [from.node.id, to.node.id], edgeIds: [edge.id] });
      continue;
    }
    const key = `${from.node.id}->${to.node.id}`;
    const existing = connections.get(key);
    if (existing) existing.edgeIds.push(edge.id);
    else connections.set(key, { kind: check.kind, from, to, edgeIds: [edge.id], tfName: `${from.tfName}_to_${to.tfName}` });
  }
  return { connections: [...connections.values()], rejections };
}
