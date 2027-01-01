import type { DiagramFeed, SavedDiagram } from "../domain/model.js";

export class InMemoryDiagramFeed implements DiagramFeed {
  private readonly listeners = new Map<string, Set<(event: SavedDiagram) => void>>();

  publish(event: SavedDiagram): void {
    for (const listener of this.listeners.get(event.projectId) ?? []) listener(event);
  }

  subscribe(projectId: string, listener: (event: SavedDiagram) => void): () => void {
    const set = this.listeners.get(projectId) ?? new Set();
    set.add(listener);
    this.listeners.set(projectId, set);
    return () => {
      set.delete(listener);
      if (!set.size) this.listeners.delete(projectId);
    };
  }
}
