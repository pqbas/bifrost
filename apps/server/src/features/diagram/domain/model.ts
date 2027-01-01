import type { Diagram } from "../../../shared/diagram.js";

export type { Diagram };

export interface DiagramRepository {
  get(projectId: string): Promise<Diagram>;
  update(projectId: string, diagram: Diagram): Promise<void>;
}

export interface SavedDiagram {
  projectId: string;
  diagram: Diagram;
  writer: string | null;
}

export interface DiagramFeed {
  publish(event: SavedDiagram): void;
  subscribe(projectId: string, listener: (event: SavedDiagram) => void): () => void;
}

export const NO_FEED: DiagramFeed = { publish: () => undefined, subscribe: () => () => undefined };

export function nextRevision(previous: string | undefined, now: Date): string {
  const stamp = now.getTime();
  const after = previous ? Date.parse(previous) + 1 : Number.NEGATIVE_INFINITY;
  return new Date(Number.isFinite(after) && after > stamp ? after : stamp).toISOString();
}
