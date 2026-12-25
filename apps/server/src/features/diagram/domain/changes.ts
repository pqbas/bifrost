import {
  BLOCK_NAME_MAX,
  BLOCKS,
  blockLabel,
  blockNameError,
  hasForbiddenNameChars,
  checkConnection,
  parseBlockProperties,
  propertyFields,
  propertyShapeProblem,
  type AddBlockChange,
  type BlockProperties,
  type ConnectChange,
  type Diagram,
  type DiagramChange,
  type DiagramChangeResult,
  type DiagramEdge,
  type DiagramNode,
  type DisconnectChange,
  type PropertyInput,
  type UpdateBlockChange,
} from "@bifrost/shared";
import { InvalidInput } from "../../../shared/errors.js";
import { besidePosition, categoryPosition, handlesBetween, layoutDiagram, placeAutoBlocks } from "./layout.js";

export const MAX_CHANGES = 100;
export { BLOCK_NAME_MAX };
export const EDGE_LABEL_MAX = 40;

class ChangeRefused extends Error {}

const refuse = (message: string): never => {
  throw new ChangeRefused(message);
};

const nameKey = (name: string): string => name.trim().toLowerCase();
const describe = (n: DiagramNode): string => `${BLOCKS[n.kind].label} "${blockLabel(n)}"`;

interface Draft {
  diagram: Diagram;
  auto: Set<string>;
  wired: Set<string>;
  relaid: boolean;
  newId: () => string;
}

function findBlock(diagram: Diagram, ref: string): DiagramNode {
  const byId = diagram.nodes.find((n) => n.id === ref);
  if (byId) return byId;
  const matches = diagram.nodes.filter((n) => nameKey(blockLabel(n)) === nameKey(ref));
  if (matches.length === 1 && matches[0]) return matches[0];
  if (matches.length > 1) return refuse(`Hay varios bloques llamados "${ref}". Usa su id: ${matches.map((n) => n.id).join(", ")}.`);
  const known = diagram.nodes.map((n) => `"${blockLabel(n)}" (${n.id})`).join(", ");
  return refuse(`No existe el bloque "${ref}". ${known ? `Bloques del diagrama: ${known}.` : "El diagrama está vacío."}`);
}

function checkName(diagram: Diagram, name: string, self?: string): string {
  const trimmed = name.trim();
  if (!trimmed) refuse("El nombre no puede estar vacío.");
  const invalid = blockNameError(name);
  if (invalid) refuse(invalid);
  const clash = diagram.nodes.find((n) => n.id !== self && nameKey(blockLabel(n)) === nameKey(trimmed));
  if (clash) refuse(`Ya existe un bloque llamado "${blockLabel(clash)}" (${clash.id}). Usa otro nombre.`);
  return trimmed;
}

function defaultName(diagram: Diagram, node: Pick<DiagramNode, "kind">): string {
  const label = BLOCKS[node.kind].label;
  const taken = new Set(diagram.nodes.map((n) => nameKey(blockLabel(n))));
  if (!taken.has(nameKey(label))) return label;
  for (let i = 2; ; i++) if (!taken.has(nameKey(`${label} ${i}`))) return `${label} ${i}`;
}

function mergeProperties(node: Pick<DiagramNode, "kind" | "properties">, input: PropertyInput): BlockProperties | undefined {
  const fields = propertyFields(node.kind);
  const current: Record<string, unknown> = { ...(node.properties ?? {}) };
  const problems: string[] = [];
  for (const [field, value] of Object.entries(input)) {
    if (field === "kind") {
      if (value !== node.kind) problems.push(`kind: debe ser "${node.kind}" o faltar.`);
      continue;
    }
    const spec = fields[field];
    if (!spec) {
      const accepted = Object.keys(fields);
      problems.push(`${field}: ${BLOCKS[node.kind].label} no tiene esa propiedad. ${accepted.length ? `Acepta: ${accepted.join(", ")}.` : "No tiene propiedades."}`);
      continue;
    }
    if (value === null) {
      delete current[field];
      continue;
    }
    const shape = propertyShapeProblem(spec, value);
    if (shape) problems.push(`${field}: ${shape}`);
    else current[field] = value;
  }
  if (problems.length) refuse(`Propiedades inválidas. ${problems.join(" ")}`);
  const overrides = Object.keys(current).filter((k) => k !== "kind");
  if (!overrides.length) return undefined;
  const parsed = parseBlockProperties(node.kind, { ...current, kind: node.kind });
  if (!parsed.ok) return refuse(`Propiedades inválidas. ${parsed.error}`);
  return parsed.properties;
}

function withProperties(node: DiagramNode, properties: BlockProperties | undefined): DiagramNode {
  const { properties: _old, ...rest } = node;
  return properties ? { ...rest, properties } : rest;
}

function checkWiresOf(diagram: Diagram, node: DiagramNode): void {
  const byId = new Map(diagram.nodes.map((n) => [n.id, n]));
  for (const edge of diagram.edges) {
    if (edge.source !== node.id && edge.target !== node.id) continue;
    const from = byId.get(edge.source);
    const to = byId.get(edge.target);
    if (!from || !to) continue;
    const check = checkConnection(from, to);
    if (!check.ok) refuse(`Ese cambio rompe la conexión ${describe(from)} -> ${describe(to)}: ${check.reason}`);
  }
}

function addBlock(draft: Draft, change: AddBlockChange): DiagramChangeResult {
  const { diagram } = draft;
  const id = draft.newId();
  const name = change.name === undefined ? defaultName(diagram, change) : checkName(diagram, change.name);
  const properties = change.properties ? mergeProperties({ kind: change.kind }, change.properties) : undefined;
  let position = change.position;
  if (!position && change.near) position = besidePosition(diagram.nodes, findBlock(diagram, change.near));
  if (!position) {
    position = categoryPosition(diagram.nodes, change.kind);
    draft.auto.add(id);
  }
  const node: DiagramNode = { id, kind: change.kind, position: { x: Math.round(position.x), y: Math.round(position.y) }, name, ...(properties ? { properties } : {}) };
  draft.diagram = { ...diagram, nodes: [...diagram.nodes, node] };
  return { op: "addBlock", blockId: id, summary: `Agregado ${describe(node)} (${id}).` };
}

function updateBlock(draft: Draft, change: UpdateBlockChange): DiagramChangeResult {
  const { diagram } = draft;
  const before = findBlock(diagram, change.block);
  let node: DiagramNode = { ...before };
  const done: string[] = [];
  if (change.name !== undefined) {
    node.name = checkName(diagram, change.name, before.id);
    done.push(`renombrado a "${node.name}"`);
  }
  if (change.position) {
    node.position = { x: Math.round(change.position.x), y: Math.round(change.position.y) };
    draft.auto.delete(node.id);
    done.push("movido");
  }
  if (change.properties) {
    node = withProperties(node, mergeProperties(node, change.properties));
    done.push("propiedades actualizadas");
  }
  if (!done.length) refuse(`No indicaste qué cambiar en ${describe(before)}. Usa name, position o properties.`);
  const next = { ...diagram, nodes: diagram.nodes.map((n) => (n.id === node.id ? node : n)) };
  checkWiresOf(next, node);
  draft.diagram = next;
  return { op: "updateBlock", blockId: node.id, summary: `${describe(before)}: ${done.join(", ")}.` };
}

function removeBlock(draft: Draft, block: string): DiagramChangeResult {
  const { diagram } = draft;
  const node = findBlock(diagram, block);
  const wires = diagram.edges.filter((e) => e.source === node.id || e.target === node.id).length;
  draft.diagram = { ...diagram, nodes: diagram.nodes.filter((n) => n.id !== node.id), edges: diagram.edges.filter((e) => e.source !== node.id && e.target !== node.id) };
  draft.auto.delete(node.id);
  return { op: "removeBlock", blockId: node.id, summary: `Eliminado ${describe(node)}${wires ? ` y sus ${wires} conexiones` : ""}.` };
}

function connect(draft: Draft, change: ConnectChange): DiagramChangeResult {
  const { diagram } = draft;
  const from = findBlock(diagram, change.from);
  const to = findBlock(diagram, change.to);
  if (from.id !== to.id && diagram.edges.some((e) => e.source === from.id && e.target === to.id)) refuse("Estos bloques ya están conectados.");
  const check = checkConnection(from, to);
  if (!check.ok) refuse(check.reason);
  const label = change.label?.trim();
  if (change.label && hasForbiddenNameChars(change.label)) refuse("La etiqueta no puede tener saltos de línea, tabulaciones ni caracteres de control.");
  if (label && label.length > EDGE_LABEL_MAX) refuse(`La etiqueta admite hasta ${EDGE_LABEL_MAX} caracteres.`);
  const edge: DiagramEdge = { id: draft.newId(), source: from.id, target: to.id, ...(label ? { label } : {}) };
  draft.diagram = { ...diagram, edges: [...diagram.edges, edge] };
  draft.wired.add(edge.id);
  return { op: "connect", edgeId: edge.id, summary: `Conectado ${describe(from)} -> ${describe(to)} (${edge.id}).` };
}

function disconnect(draft: Draft, change: DisconnectChange): DiagramChangeResult {
  const { diagram } = draft;
  let matches: DiagramEdge[];
  if (change.edge) {
    matches = diagram.edges.filter((e) => e.id === change.edge);
    if (!matches.length) refuse(`No existe la conexión ${change.edge}.`);
  } else {
    if (!change.from || !change.to) return refuse("Indica edge, o from y to.");
    const from = findBlock(diagram, change.from);
    const to = findBlock(diagram, change.to);
    matches = diagram.edges.filter((e) => e.source === from.id && e.target === to.id);
    if (!matches.length) refuse(`${describe(from)} no está conectado a ${describe(to)}.`);
  }
  const removed = new Set(matches.map((e) => e.id));
  draft.diagram = { ...diagram, edges: diagram.edges.filter((e) => !removed.has(e.id)) };
  return { op: "disconnect", ...(matches[0] ? { edgeId: matches[0].id } : {}), summary: `Eliminada${removed.size > 1 ? "s" : ""} ${removed.size} conexión${removed.size > 1 ? "es" : ""}.` };
}

function applyOne(draft: Draft, change: DiagramChange): DiagramChangeResult {
  switch (change.op) {
    case "addBlock":
      return addBlock(draft, change);
    case "updateBlock":
      return updateBlock(draft, change);
    case "removeBlock":
      return removeBlock(draft, change.block);
    case "connect":
      return connect(draft, change);
    case "disconnect":
      return disconnect(draft, change);
    case "layout":
      draft.diagram = layoutDiagram(draft.diagram);
      draft.auto.clear();
      draft.relaid = true;
      return { op: "layout", summary: `Diagrama ordenado por capas (${draft.diagram.nodes.length} bloques).` };
  }
}

function withHandles(diagram: Diagram, rewire: (e: DiagramEdge) => boolean): Diagram {
  const byId = new Map(diagram.nodes.map((n) => [n.id, n]));
  const edges = diagram.edges.map((e) => {
    const from = byId.get(e.source);
    const to = byId.get(e.target);
    return from && to && rewire(e) ? { ...e, ...handlesBetween(from.position, to.position) } : e;
  });
  return { ...diagram, edges };
}

export interface AppliedChanges {
  diagram: Diagram;
  results: DiagramChangeResult[];
}

export function applyChanges(diagram: Diagram, changes: readonly DiagramChange[], newId: () => string = () => crypto.randomUUID()): AppliedChanges {
  if (!changes.length) throw new InvalidInput("No hay cambios que aplicar.");
  if (changes.length > MAX_CHANGES) throw new InvalidInput(`Se aceptan hasta ${MAX_CHANGES} cambios por llamada.`);
  const draft: Draft = { diagram, auto: new Set(), wired: new Set(), relaid: false, newId };
  const results: DiagramChangeResult[] = [];
  changes.forEach((change, i) => {
    try {
      results.push(applyOne(draft, change));
    } catch (err) {
      if (!(err instanceof ChangeRefused)) throw err;
      const prefix = changes.length > 1 ? `Cambio ${i + 1} (${change.op}) rechazado, no se guardó ninguno: ` : "";
      throw new InvalidInput(`${prefix}${err.message}`);
    }
  });
  const placed = placeAutoBlocks(draft.diagram, draft.auto);
  const rewire = (e: DiagramEdge): boolean => draft.relaid || draft.wired.has(e.id) || draft.auto.has(e.source) || draft.auto.has(e.target);
  return { diagram: withHandles(placed, rewire), results };
}
