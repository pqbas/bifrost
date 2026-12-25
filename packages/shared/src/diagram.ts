import { isBlockKind, type BlockKind } from "./blocks.js";
import { BLOCK_NAME_MAX, blockNameError, hasForbiddenNameChars, sanitizeNameText } from "./naming.js";
import { parseBlockProperties, type BlockProperties } from "./properties.js";
import { BLOCK_DEFINITIONS } from "./blocks.js";
import { isCloudProvider, providerOf, type CloudProvider } from "./providers.js";

export const DIAGRAM_VERSION = 1 as const;

export interface Position {
  x: number;
  y: number;
}

/** A component placed on the canvas. */
export interface DiagramNode {
  id: string;
  kind: BlockKind;
  position: Position;
  /** User given name; falls back to the block label when absent. */
  name?: string;
  properties?: BlockProperties;
}

/** A dotted zone grouping nodes (an AWS account, a VPC, a stage). */
export interface DiagramZone {
  id: string;
  title: string;
  position: Position;
  width: number;
  height: number;
}

/** A wire between two nodes. */
export interface DiagramEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
  /** Optional short verb, e.g. "publica" or "lee". */
  label?: string;
}

export interface Diagram {
  version: typeof DIAGRAM_VERSION;
  name: string;
  provider?: CloudProvider;
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  zones: DiagramZone[];
  updatedAt?: string;
}

export function emptyDiagram(name = "Untitled"): Diagram {
  return { version: DIAGRAM_VERSION, name, nodes: [], edges: [], zones: [] };
}

/* ---------- runtime validation (shared by frontend and backend) ---------- */

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const optStr = (v: unknown): v is string | undefined => v === undefined || isStr(v);
const isPos = (v: unknown): v is Position => isRec(v) && isNum(v.x) && isNum(v.y);

function isNode(v: unknown): v is DiagramNode {
  return isRec(v) && isStr(v.id) && isBlockKind(v.kind) && isPos(v.position) && optStr(v.name);
}
function isZone(v: unknown): v is DiagramZone {
  return isRec(v) && isStr(v.id) && isStr(v.title) && isPos(v.position) && isNum(v.width) && isNum(v.height);
}
function isEdge(v: unknown): v is DiagramEdge {
  return (
    isRec(v) && isStr(v.id) && isStr(v.source) && isStr(v.target) &&
    optStr(v.sourceHandle) && optStr(v.targetHandle) && optStr(v.label)
  );
}

function parseNodeProperties(nodes: DiagramNode[]): { ok: true; nodes: DiagramNode[] } | { ok: false; error: string } {
  const out: DiagramNode[] = [];
  for (const node of nodes) {
    const { properties: rawProperties, ...rest } = node as DiagramNode & { properties?: unknown };
    if (rawProperties === undefined) {
      out.push(rest);
      continue;
    }
    const parsed = parseBlockProperties(node.kind, rawProperties);
    if (!parsed.ok) return { ok: false, error: `node ${node.id}: ${parsed.error}` };
    out.push({ ...rest, properties: parsed.properties });
  }
  return { ok: true, nodes: out };
}

export type ParseResult = { ok: true; diagram: Diagram } | { ok: false; error: string };

export interface ParseDiagramOptions {
  names?: "sanitizeOnLoad" | "rejectOnSave";
}

const CONTROL_TEXT_ERROR = "no puede tener saltos de línea, tabulaciones ni caracteres de control";

type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

function checkTexts(diagram: Diagram, reject: boolean): Checked<Diagram> {
  if (hasForbiddenNameChars(diagram.name)) {
    if (reject) return { ok: false, error: `El nombre del diagrama ${CONTROL_TEXT_ERROR}.` };
    diagram.name = sanitizeNameText(diagram.name) || "Untitled";
  }
  const nodes: DiagramNode[] = [];
  for (const node of diagram.nodes) {
    if (node.name === undefined || !blockNameError(node.name)) {
      nodes.push(node);
      continue;
    }
    if (reject) return { ok: false, error: `Bloque ${node.id}: ${blockNameError(node.name)}` };
    const { name, ...rest } = node;
    const clean = sanitizeNameText(name, BLOCK_NAME_MAX);
    nodes.push(clean ? { ...rest, name: clean } : rest);
  }
  const zones: DiagramZone[] = [];
  for (const zone of diagram.zones) {
    if (!hasForbiddenNameChars(zone.title)) zones.push(zone);
    else if (reject) return { ok: false, error: `El título de la zona ${zone.id} ${CONTROL_TEXT_ERROR}.` };
    else zones.push({ ...zone, title: sanitizeNameText(zone.title) });
  }
  const edges: DiagramEdge[] = [];
  for (const edge of diagram.edges) {
    if (edge.label === undefined || !hasForbiddenNameChars(edge.label)) edges.push(edge);
    else if (reject) return { ok: false, error: `La etiqueta de la conexión ${edge.id} ${CONTROL_TEXT_ERROR}.` };
    else {
      const { label, ...rest } = edge;
      const clean = sanitizeNameText(label);
      edges.push(clean ? { ...rest, label: clean } : rest);
    }
  }
  return { ok: true, value: { ...diagram, nodes, zones, edges } };
}

export function parseDiagram(input: unknown, options: ParseDiagramOptions = {}): ParseResult {
  if (!isRec(input)) return { ok: false, error: "diagram must be an object" };
  if (input.version !== DIAGRAM_VERSION) return { ok: false, error: `unsupported version ${String(input.version)}` };
  if (!isStr(input.name)) return { ok: false, error: "name must be a string" };
  if (input.provider !== undefined && !isCloudProvider(input.provider)) return { ok: false, error: `unsupported provider ${String(input.provider)}` };
  const provider = providerOf({ provider: input.provider });
  const { nodes, edges } = input;
  const zones = input.zones ?? [];
  if (!Array.isArray(nodes) || !nodes.every(isNode)) return { ok: false, error: "invalid nodes" };
  const withProperties = parseNodeProperties(nodes);
  if (!withProperties.ok) return withProperties;
  const foreign = nodes.find((n) => BLOCK_DEFINITIONS[n.kind].provider !== provider);
  if (foreign) return { ok: false, error: `node ${foreign.id}: ${foreign.kind} is not a ${provider} block` };
  if (!Array.isArray(edges) || !edges.every(isEdge)) return { ok: false, error: "invalid edges" };
  if (!Array.isArray(zones) || !zones.every(isZone)) return { ok: false, error: "invalid zones" };
  const ids = new Set(nodes.map((n) => n.id));
  const dangling = edges.find((e) => !ids.has(e.source) || !ids.has(e.target));
  if (dangling) return { ok: false, error: `edge ${dangling.id} points to a missing node` };
  const checked = checkTexts({ version: DIAGRAM_VERSION, name: input.name, nodes: withProperties.nodes, edges, zones }, options.names === "rejectOnSave");
  if (!checked.ok) return checked;
  const diagram = checked.value;
  if (input.provider !== undefined) diagram.provider = provider;
  if (isStr(input.updatedAt)) diagram.updatedAt = input.updatedAt;
  return { ok: true, diagram };
}
