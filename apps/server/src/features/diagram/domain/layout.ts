import { BLOCKS, type BlockCategory, type BlockKind, type Diagram, type DiagramNode, type DiagramZone, type Position } from "@bifrost/shared";

export const LAYOUT = { column: 240, row: 150, origin: { x: 80, y: 80 } } as const;

const CATEGORY_COLUMN: Record<BlockCategory, number> = { entry: 0, compute: 1, messaging: 2, data: 3, ai: 3, external: 4 };

export const categoryColumn = (kind: BlockKind): number => CATEGORY_COLUMN[BLOCKS[kind].category];

const overlaps = (a: Position, b: Position): boolean => Math.abs(a.x - b.x) < LAYOUT.column / 2 && Math.abs(a.y - b.y) < LAYOUT.row / 2;

export function freeSlot(taken: readonly Position[], wanted: Position): Position {
  for (let step = 0; step < 200; step++) {
    const offset = step === 0 ? 0 : Math.ceil(step / 2) * (step % 2 === 1 ? 1 : -1);
    const candidate = { x: Math.round(wanted.x), y: Math.round(wanted.y + offset * LAYOUT.row) };
    if (!taken.some((p) => overlaps(p, candidate))) return candidate;
  }
  return { x: Math.round(wanted.x), y: Math.round(wanted.y) };
}

function contentOrigin(nodes: readonly DiagramNode[]): Position {
  if (!nodes.length) return LAYOUT.origin;
  return { x: Math.min(...nodes.map((n) => n.position.x)), y: Math.min(...nodes.map((n) => n.position.y)) };
}

export function categoryPosition(placed: readonly DiagramNode[], kind: BlockKind): Position {
  const origin = contentOrigin(placed);
  return freeSlot(
    placed.map((n) => n.position),
    { x: origin.x + categoryColumn(kind) * LAYOUT.column, y: origin.y },
  );
}

export const besidePosition = (placed: readonly DiagramNode[], near: DiagramNode): Position =>
  freeSlot(
    placed.map((n) => n.position),
    { x: near.position.x + LAYOUT.column, y: near.position.y },
  );

function layers(diagram: Pick<Diagram, "nodes" | "edges">): Map<string, number> {
  const ids = new Set(diagram.nodes.map((n) => n.id));
  const edges = diagram.edges.filter((e) => ids.has(e.source) && ids.has(e.target) && e.source !== e.target);
  const connected = new Set(edges.flatMap((e) => [e.source, e.target]));
  const layer = new Map<string, number>();
  for (const n of diagram.nodes) layer.set(n.id, connected.has(n.id) ? 0 : categoryColumn(n.kind));
  for (let pass = 0; pass < diagram.nodes.length; pass++) {
    let changed = false;
    for (const e of edges) {
      const next = (layer.get(e.source) ?? 0) + 1;
      if (next > (layer.get(e.target) ?? 0) && next <= diagram.nodes.length) {
        layer.set(e.target, next);
        changed = true;
      }
    }
    if (!changed) break;
  }
  return layer;
}

export function layoutPositions(diagram: Pick<Diagram, "nodes" | "edges">): Map<string, Position> {
  const layer = layers(diagram);
  const columns = new Map<number, DiagramNode[]>();
  for (const n of diagram.nodes) {
    const l = layer.get(n.id) ?? 0;
    columns.set(l, [...(columns.get(l) ?? []), n]);
  }
  const tallest = Math.max(0, ...[...columns.values()].map((c) => c.length));
  const row = new Map<string, number>();
  const positions = new Map<string, Position>();
  for (const l of [...columns.keys()].sort((a, b) => a - b)) {
    const column = columns.get(l) ?? [];
    const score = (n: DiagramNode): number => {
      const parents = diagram.edges.filter((e) => e.target === n.id && row.has(e.source)).map((e) => row.get(e.source) ?? 0);
      return parents.length ? parents.reduce((a, b) => a + b, 0) / parents.length : n.position.y / LAYOUT.row;
    };
    const ordered = [...column].sort((a, b) => score(a) - score(b));
    const top = (tallest - ordered.length) / 2;
    ordered.forEach((n, i) => {
      row.set(n.id, top + i);
      positions.set(n.id, { x: LAYOUT.origin.x + l * LAYOUT.column, y: Math.round(LAYOUT.origin.y + (top + i) * LAYOUT.row) });
    });
  }
  return positions;
}

export const BLOCK_BOX = { width: 120, height: 90 } as const;
const ZONE_GAP = 80;

const outsideClouds = (n: DiagramNode): boolean => BLOCKS[n.kind].category === "external";

function insideZone(zones: readonly DiagramZone[], p: Position): boolean {
  return zones.some(
    (z) => p.x + BLOCK_BOX.width > z.position.x && p.x < z.position.x + z.width && p.y + BLOCK_BOX.height > z.position.y && p.y < z.position.y + z.height,
  );
}

export function keepOutsideZones(diagram: Diagram, movable: (n: DiagramNode) => boolean): Diagram {
  const zones = diagram.zones;
  if (!zones.length) return diagram;
  const right = Math.max(...zones.map((z) => z.position.x + z.width)) + ZONE_GAP;
  const placed = new Map(diagram.nodes.map((n) => [n.id, n.position]));
  const nodes = diagram.nodes.map((n) => {
    if (!outsideClouds(n) || !movable(n) || !insideZone(zones, n.position)) return n;
    const others = [...placed.entries()].filter(([id]) => id !== n.id).map(([, p]) => p);
    const position = freeSlot(others, { x: right, y: n.position.y });
    placed.set(n.id, position);
    return { ...n, position };
  });
  return { ...diagram, nodes };
}

export function layoutDiagram(diagram: Diagram): Diagram {
  const positions = layoutPositions(diagram);
  const laid = { ...diagram, nodes: diagram.nodes.map((n) => ({ ...n, position: positions.get(n.id) ?? n.position })) };
  return keepOutsideZones(laid, () => true);
}

const average = (values: number[]): number => values.reduce((a, b) => a + b, 0) / values.length;

export function placeAutoBlocks(diagram: Diagram, auto: ReadonlySet<string>): Diagram {
  if (!auto.size) return diagram;
  if (diagram.nodes.every((n) => auto.has(n.id))) return layoutDiagram(diagram);
  const positions = new Map(diagram.nodes.filter((n) => !auto.has(n.id)).map((n) => [n.id, n.position]));
  const pending = diagram.nodes.filter((n) => auto.has(n.id));
  let progress = true;
  while (pending.length && progress) {
    progress = false;
    for (const node of [...pending]) {
      const parents = diagram.edges.filter((e) => e.target === node.id && positions.has(e.source)).map((e) => positions.get(e.source) as Position);
      const children = diagram.edges.filter((e) => e.source === node.id && positions.has(e.target)).map((e) => positions.get(e.target) as Position);
      const anchor = parents.length ? parents : children;
      if (!anchor.length) continue;
      const x = parents.length ? Math.max(...parents.map((p) => p.x)) + LAYOUT.column : Math.min(...children.map((p) => p.x)) - LAYOUT.column;
      positions.set(node.id, freeSlot([...positions.values()], { x, y: average(anchor.map((p) => p.y)) }));
      pending.splice(pending.indexOf(node), 1);
      progress = true;
    }
  }
  for (const node of pending) positions.set(node.id, node.position);
  return { ...diagram, nodes: diagram.nodes.map((n) => ({ ...n, position: positions.get(n.id) ?? n.position })) };
}

export function handlesBetween(from: Position, to: Position): { sourceHandle: string; targetHandle: string } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? { sourceHandle: "r", targetHandle: "l" } : { sourceHandle: "l", targetHandle: "r" };
  return dy > 0 ? { sourceHandle: "b", targetHandle: "t" } : { sourceHandle: "t", targetHandle: "b" };
}
