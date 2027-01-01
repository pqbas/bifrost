import type { DiagramEventData } from "@bifrost/shared";
import type { UnitOfWork } from "#server/shared/uow.js";
import type { DiagramFeed } from "../domain/model.js";
import { getDiagram } from "./diagram.js";

/** Revisions that can't be compared count as newer, because a repeated diagram is harmless and a lost save is not. */
const isNewer = (next: DiagramEventData, than: DiagramEventData | null): boolean => {
  const revision = Date.parse(next.diagram.updatedAt ?? "");
  const known = Date.parse(than?.diagram.updatedAt ?? "");
  return Number.isNaN(revision) || Number.isNaN(known) || revision > known;
};

/** What one client still has to receive of a diagram. It only keeps the newest save, however slowly the client reads. */
export class LiveDiagram {
  private pending: DiagramEventData | null = null;
  private lastTaken: DiagramEventData | null = null;
  private wake: (() => void) | null = null;
  readonly close: () => void;

  private constructor(feed: DiagramFeed, projectId: string) {
    this.close = feed.subscribe(projectId, ({ diagram, writer }) => {
      const event: DiagramEventData = { diagram, writer };
      // Saves at the same time can be announced out of order.
      if (!isNewer(event, this.lastTaken) || !isNewer(event, this.pending)) return;
      this.pending = event;
      this.wake?.();
    });
  }

  /** Subscribes before reading, so a save is either in the diagram read or already announced. The caller must `close` it. */
  static async connect(uow: UnitOfWork, feed: DiagramFeed, projectId: string): Promise<LiveDiagram> {
    const live = new LiveDiagram(feed, projectId);
    try {
      const read: DiagramEventData = { diagram: await getDiagram(uow, projectId), writer: null };
      if (!live.pending || !isNewer(live.pending, read)) live.pending = read;
      return live;
    } catch (error) {
      live.close();
      throw error;
    }
  }

  /** Saves that arrived before this call don't wake, they are already waiting in `next`. */
  onSave(wake: () => void): void {
    this.wake = wake;
  }

  next(): DiagramEventData | null {
    const event = this.pending;
    this.pending = null;
    if (event) this.lastTaken = event;
    return event;
  }
}
