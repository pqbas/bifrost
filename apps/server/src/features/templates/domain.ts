import type { BlockKind, Diagram } from "@bifrost/shared";

export interface Template {
  id: string;
  name: string;
  description: string;
  diagram: Diagram;
}

export interface TemplateCatalog {
  list(): Promise<Template[]>;
  get(id: string): Promise<Template | null>;
}

export function kindsOf(diagram: Diagram): BlockKind[] {
  return [...new Set(diagram.nodes.map((n) => n.kind))];
}
