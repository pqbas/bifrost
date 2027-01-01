import { BLOCKS, checkConnection, externalServiceClouds, type Diagram, type DiagramEdge } from "@bifrost/shared";
import { terraformProviderOf } from "../../../blocks/providers.js";
import type { Connection, NamedNode, Rejection, Topology } from "./model.js";
import { nameNodes } from "./names.js";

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
    else connections.set(key, { kind: check.kind, from, to, edgeIds: [edge.id], tfName: `${from.tfName}${terraformProviderOf(from.kind).wireSeparator}${to.tfName}` });
  }
  return { connections: [...connections.values()], rejections };
}

export interface ReadDiagram {
  named: NamedNode[];
  topology: Omit<Topology, "code">;
  rejections: Rejection[];
}

/** Names the blocks of a diagram and sorts its wires into the ones that work and the refused ones. */
export function readDiagram(diagram: Diagram, project: string): ReadDiagram {
  const named = nameNodes(diagram.nodes, project);
  const { connections, rejections } = classifyEdges(named, diagram.edges);
  return { named, rejections, topology: { connections, project, externalClouds: externalServiceClouds(diagram) } };
}
