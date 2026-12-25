import { isBlockKind, type AddBlockChange, type ConnectChange, type DisconnectChange, type UpdateBlockChange, type DiagramChange, type DiagramChangesResponse, type Position, type PutDiagramResponse } from "@bifrost/shared";
import { InvalidInput } from "../../../shared/errors.js";
import type { AppliedChanges } from "../domain/changes.js";
import { toDiagram, type Diagram } from "../../../shared/diagram.js";

export const parseDiagramBody = toDiagram;

export const toSaveOut = (saved: Diagram): PutDiagramResponse => ({ ok: true, updatedAt: saved.updatedAt ?? "" });

export const toChangesOut = (applied: AppliedChanges): DiagramChangesResponse => ({
  diagram: applied.diagram,
  updatedAt: applied.diagram.updatedAt ?? "",
  results: applied.results,
});

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const WRITER = /^[A-Za-z0-9_.:-]{1,64}$/;

export const writerHeader = (value: string | undefined): string | null => (value && WRITER.test(value) ? value : null);

function fail(index: number, message: string): never {
  throw new InvalidInput(`changes[${index}]: ${message}`);
}

function text(c: Rec, field: string, index: number, required: true): string;
function text(c: Rec, field: string, index: number, required?: false): string | undefined;
function text(c: Rec, field: string, index: number, required = false): string | undefined {
  const value = c[field];
  if (value === undefined && !required) return undefined;
  if (typeof value !== "string" || (required && !value.trim())) fail(index, `${field} must be a${required ? " non-empty" : ""} string`);
  return value;
}

function position(c: Rec, index: number): Position | undefined {
  const value = c.position;
  if (value === undefined) return undefined;
  if (!isRec(value) || typeof value.x !== "number" || typeof value.y !== "number" || !Number.isFinite(value.x) || !Number.isFinite(value.y))
    fail(index, "position must be {x, y} numbers");
  return { x: value.x, y: value.y };
}

function properties(c: Rec, index: number): Rec | undefined {
  const value = c.properties;
  if (value === undefined) return undefined;
  if (!isRec(value)) fail(index, "properties must be an object");
  return value;
}

type Loose<T> = { [K in keyof T]: T[K] | undefined };
const defined = <T extends DiagramChange>(o: Loose<T>): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

function parseChange(raw: unknown, index: number): DiagramChange {
  if (!isRec(raw)) fail(index, "must be an object");
  switch (raw.op) {
    case "addBlock": {
      if (!isBlockKind(raw.kind)) fail(index, `unknown block kind ${JSON.stringify(raw.kind)}`);
      return defined<AddBlockChange>({ op: "addBlock", kind: raw.kind, name: text(raw, "name", index), properties: properties(raw, index), position: position(raw, index), near: text(raw, "near", index) });
    }
    case "updateBlock":
      return defined<UpdateBlockChange>({ op: "updateBlock", block: text(raw, "block", index, true), name: text(raw, "name", index), position: position(raw, index), properties: properties(raw, index) });
    case "removeBlock":
      return { op: "removeBlock", block: text(raw, "block", index, true) };
    case "connect":
      return defined<ConnectChange>({ op: "connect", from: text(raw, "from", index, true), to: text(raw, "to", index, true), label: text(raw, "label", index) });
    case "disconnect":
      return defined<DisconnectChange>({ op: "disconnect", edge: text(raw, "edge", index), from: text(raw, "from", index), to: text(raw, "to", index) });
    case "layout":
      return { op: "layout" };
    default:
      return fail(index, `unknown op ${JSON.stringify(raw.op)}`);
  }
}

export function parseChangesBody(body: unknown): DiagramChange[] {
  if (!isRec(body) || !Array.isArray(body.changes)) throw new InvalidInput("body must be {changes: [...]}");
  return body.changes.map(parseChange);
}
