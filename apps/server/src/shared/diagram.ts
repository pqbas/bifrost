import { emptyDiagram, parseDiagram, type Diagram } from "@bifrost/shared";
import { InvalidInput, NotFound } from "./errors.js";

export type { Diagram };

export const newDiagram = (): Diagram => emptyDiagram();

export function toDiagram(input: unknown): Diagram {
  const parsed = parseDiagram(input, { names: "rejectOnSave" });
  if (!parsed.ok) throw new InvalidInput(parsed.error);
  return parsed.diagram;
}

export function newDiagramIfMissing(err: unknown): Diagram {
  if (err instanceof NotFound) return newDiagram();
  throw err;
}

export function nullIfMissing(err: unknown): null {
  if (err instanceof NotFound) return null;
  throw err;
}
