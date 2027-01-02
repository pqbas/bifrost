import { mergeDiagrams, sameDiagramContent, type Diagram } from "@bifrost/shared";

interface Step {
  before: Diagram;
  after: Diagram;
}

const MAX_STEPS = 100;
const GROUP_MS = 500;

const idsOf = (d: Diagram): string => JSON.stringify([d.nodes, d.edges, d.zones].map((items) => items.map((i) => i.id)));

/** Drops what the step kept and someone else deleted later, so undoing an edit never brings it back. */
function withoutDeletedSince<T extends { id: string }>(before: T[], after: T[], current: T[]): T[] {
  const kept = new Set(after.map((i) => i.id));
  const alive = new Set(current.map((i) => i.id));
  return before.filter((i) => !kept.has(i.id) || alive.has(i.id));
}

function revert({ before, after }: Step, current: Diagram): Diagram {
  const target: Diagram = {
    ...before,
    nodes: withoutDeletedSince(before.nodes, after.nodes, current.nodes),
    edges: withoutDeletedSince(before.edges, after.edges, current.edges),
    zones: withoutDeletedSince(before.zones, after.zones, current.zones),
  };
  return mergeDiagrams(after, target, current);
}

/** The local changes of an open diagram that can be undone. */
export class DiagramHistory {
  private steps: Step[] = [];
  /** When the last step changed, or null if the next change can't join it. */
  private groupedAt: number | null = null;
  /** The last step belongs to a drag or resize that hasn't ended, so its next change joins it however long the pause. */
  private gestureOpen = false;

  constructor(private current: Diagram) {}

  /** `inGesture` is true while a drag or resize is in progress. Its release can come with or without new content. */
  record(diagram: Diagram, now = Date.now(), inGesture = false): void {
    if (sameDiagramContent(diagram, this.current)) {
      if (!inGesture) this.gestureOpen = false;
      return;
    }
    const editsOnly = idsOf(diagram) === idsOf(this.current);
    const last = this.steps.at(-1);
    const joins = this.gestureOpen || (this.groupedAt !== null && now - this.groupedAt < GROUP_MS);
    if (last && editsOnly && joins) last.after = diagram;
    else this.steps = [...this.steps, { before: this.current, after: diagram }].slice(-MAX_STEPS);
    this.groupedAt = editsOnly ? now : null;
    this.gestureOpen = inGesture && editsOnly;
    this.current = diagram;
  }

  /** Takes a diagram changed from elsewhere, which isn't a step. */
  rebase(diagram: Diagram): void {
    this.current = diagram;
    this.groupedAt = null;
    this.gestureOpen = false;
  }

  undo(): Diagram | null {
    this.groupedAt = null;
    this.gestureOpen = false;
    for (let step = this.steps.pop(); step; step = this.steps.pop()) {
      const reverted = revert(step, this.current);
      if (sameDiagramContent(reverted, this.current)) continue;
      this.current = reverted;
      return reverted;
    }
    return null;
  }
}
