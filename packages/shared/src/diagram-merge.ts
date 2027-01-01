import type { Diagram, DiagramEdge, DiagramNode, DiagramZone } from "./diagram.js";

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`)
      .join(",")}}`;
  return JSON.stringify(value) ?? "undefined";
}

const same = (a: unknown, b: unknown): boolean => stable(a) === stable(b);

function pick<T>(base: T, local: T, remote: T): T {
  if (same(base, local)) return remote;
  if (same(base, remote)) return local;
  return local;
}

const NODE_FIELDS = ["kind", "position", "name", "properties"] as const satisfies readonly (keyof DiagramNode)[];

function mergeNode(base: DiagramNode, local: DiagramNode, remote: DiagramNode): DiagramNode {
  const merged: Record<string, unknown> = { id: remote.id };
  for (const field of NODE_FIELDS) {
    const value = pick(base[field], local[field], remote[field]);
    if (value !== undefined) merged[field] = value;
  }
  return merged as unknown as DiagramNode;
}

function mergeById<T extends { id: string }>(base: T[], local: T[], remote: T[], mergeItem: (b: T, l: T, r: T) => T = pick): T[] {
  const index = (items: T[]): Map<string, T> => new Map(items.map((i) => [i.id, i]));
  const [b, l, r] = [index(base), index(local), index(remote)];
  const ids = [...remote.map((i) => i.id), ...local.map((i) => i.id).filter((id) => !r.has(id))];
  const out: T[] = [];
  for (const id of ids) {
    const [bi, li, ri] = [b.get(id), l.get(id), r.get(id)];
    const merged = bi && li && ri ? mergeItem(bi, li, ri) : pick(bi, li, ri);
    if (merged) out.push(merged);
  }
  return out;
}

export function mergeDiagrams(base: Diagram, local: Diagram, remote: Diagram): Diagram {
  const nodes = mergeById<DiagramNode>(base.nodes, local.nodes, remote.nodes, mergeNode);
  const ids = new Set(nodes.map((n) => n.id));
  const edges = mergeById<DiagramEdge>(base.edges, local.edges, remote.edges).filter((e) => ids.has(e.source) && ids.has(e.target));
  const zones = mergeById<DiagramZone>(base.zones, local.zones, remote.zones);
  const merged: Diagram = { version: remote.version, name: pick(base.name, local.name, remote.name), nodes, edges, zones };
  const provider = pick(base.provider, local.provider, remote.provider);
  if (provider !== undefined) merged.provider = provider;
  if (remote.updatedAt !== undefined) merged.updatedAt = remote.updatedAt;
  return merged;
}

export const sameDiagramContent = (a: Diagram, b: Diagram): boolean =>
  same({ ...a, updatedAt: undefined }, { ...b, updatedAt: undefined });
