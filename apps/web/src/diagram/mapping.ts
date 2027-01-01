import type { CloudProvider, Diagram, DiagramEdge, DiagramNode, DiagramZone } from "@bifrost/shared";
import { DIAGRAM_VERSION } from "@bifrost/shared";
import type { FlowEdge, FlowNode } from "./flow-types";

export const ZONE_Z = -1;

/** Diagram model (persisted) -> React Flow state. */
export function toFlow(d: Diagram): { nodes: FlowNode[]; edges: FlowEdge[] } {
  const zones: FlowNode[] = d.zones.map((z) => ({
    id: z.id,
    type: "zone",
    position: z.position,
    width: z.width,
    height: z.height,
    zIndex: ZONE_Z,
    data: { title: z.title, ...(z.provider ? { provider: z.provider } : {}) },
  }));
  const blocks: FlowNode[] = d.nodes.map((n) => ({
    id: n.id,
    type: "block",
    position: n.position,
    data: { kind: n.kind, ...(n.name === undefined ? {} : { name: n.name }), ...(n.properties ? { properties: n.properties } : {}) },
  }));
  const edges: FlowEdge[] = d.edges.map((e) => ({
    id: e.id,
    type: "wire",
    source: e.source,
    target: e.target,
    sourceHandle: e.sourceHandle ?? null,
    targetHandle: e.targetHandle ?? null,
    data: e.label === undefined ? {} : { label: e.label },
  }));
  return { nodes: [...zones, ...blocks], edges };
}

/** React Flow state -> diagram model (persisted). */
export function fromFlow(name: string, nodes: FlowNode[], edges: FlowEdge[], provider?: CloudProvider): Diagram {
  const out: DiagramNode[] = [];
  const zones: DiagramZone[] = [];
  for (const n of nodes) {
    const position = { x: Math.round(n.position.x), y: Math.round(n.position.y) };
    if (n.type === "zone") {
      zones.push({
        id: n.id,
        title: n.data.title,
        position,
        width: Math.round(n.width ?? n.measured?.width ?? 400),
        height: Math.round(n.height ?? n.measured?.height ?? 260),
        ...(n.data.provider ? { provider: n.data.provider } : {}),
      });
    } else {
      out.push({
        id: n.id,
        kind: n.data.kind,
        position,
        ...(n.data.name ? { name: n.data.name } : {}),
        ...(n.data.properties ? { properties: n.data.properties } : {}),
      });
    }
  }
  const ids = new Set(out.map((n) => n.id));
  const wires: DiagramEdge[] = edges
    .filter((e) => ids.has(e.source) && ids.has(e.target))
    .map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      ...(e.sourceHandle ? { sourceHandle: e.sourceHandle } : {}),
      ...(e.targetHandle ? { targetHandle: e.targetHandle } : {}),
      ...(e.data?.label ? { label: e.data.label } : {}),
    }));
  return { version: DIAGRAM_VERSION, name, ...(provider ? { provider } : {}), nodes: out, edges: wires, zones };
}
