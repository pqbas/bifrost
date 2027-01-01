import { mergeDiagrams, sameDiagramContent, type Diagram } from "@bifrost/shared";
import type { KeptChanges } from "./kept-change";

export type SaveStatus = "idle" | "saving" | "saved" | "error";

export type SaveOutcome = { status: "saved"; updatedAt: string } | { status: "conflict" };

export interface SyncApi {
  load(): Promise<Diagram>;
  save(diagram: Diagram, baseRevision: string | null): Promise<SaveOutcome>;
}

export interface SyncHandlers {
  onRemote(diagram: Diagram, initial: boolean): void;
  onStatus(status: SaveStatus): void;
  onLoadError(message: string): void;
  onSaved?(updatedAt: string): void;
  onKept?(pending: boolean): void;
}

export interface LeaveOptions {
  kept: KeptChanges;
  retryMs?: number;
}

const LEAVE_ATTEMPTS = 2;
const LEAVE_RETRY_MS = 1000;
const CONFLICT_ROUNDS = 3;

const newer = (candidate: string | undefined, than: string | undefined): boolean => !than || (candidate !== undefined && candidate > than);

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export class DiagramSync {
  private base: Diagram | null = null;
  private local: Diagram | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<void> | null = null;
  private lastSent: Diagram | null = null;
  private failed = false;
  private disposed = false;
  private keptId: string | null = null;
  private heldUntilRetryOrEdit = false;
  private awaitingCanvasEcho = false;

  constructor(
    private readonly api: SyncApi,
    private readonly handlers: SyncHandlers,
    private readonly delayMs = 500,
    private readonly leave: LeaveOptions | null = null,
  ) {}

  async start(): Promise<void> {
    try {
      const remote = await this.api.load();
      if (this.disposed) return;
      this.base = remote;
      this.local = remote;
      const kept = this.leave?.kept.read();
      if (kept) this.recover(kept.id, mergeDiagrams(kept.base, kept.local, remote));
      this.handlers.onRemote(this.local, true);
      if (this.heldUntilRetryOrEdit) this.handlers.onKept?.(true);
    } catch (err) {
      if (!this.disposed) this.handlers.onLoadError(err instanceof Error ? err.message : String(err));
    }
  }

  get dirty(): boolean {
    return this.base !== null && this.local !== null && !sameDiagramContent(this.local, this.base);
  }

  setLocal(diagram: Diagram): void {
    if (!this.base || this.disposed) return;
    const echo = this.awaitingCanvasEcho;
    this.awaitingCanvasEcho = false;
    const unchanged = this.local !== null && sameDiagramContent(diagram, this.local);
    this.local = diagram;
    if (this.heldUntilRetryOrEdit && (echo || unchanged)) return;
    this.heldUntilRetryOrEdit = false;
    this.failed = false;
    if (this.dirty) return this.schedule();
    this.cancelTimer();
    if (!this.running) this.forgetKeptIfSaved();
  }

  receive(remote: Diagram): void {
    if (this.disposed) return;
    const merge = this.mergeNewer(remote);
    if (!merge) return;
    if (merge.changedLocal) this.handlers.onRemote(merge.merged, false);
    if (!this.dirty) this.forgetKeptIfSaved();
    else if (!this.heldUntilRetryOrEdit) this.schedule();
  }

  retry(): void {
    if (!this.base || this.disposed || this.running) return;
    this.heldUntilRetryOrEdit = false;
    this.failed = false;
    if (this.dirty) this.flush();
    else this.forgetKeptIfSaved();
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelTimer();
    this.keepIfUnsaved();
    let attempts = 0;
    if (this.running) {
      const { base } = this;
      await this.running;
      if (this.base !== base) this.keepIfUnsaved();
      if (this.failed && this.lastSent && this.local && sameDiagramContent(this.lastSent, this.local)) attempts = 1;
    }
    while (this.dirty && attempts < LEAVE_ATTEMPTS) {
      if (attempts > 0) await wait(this.leave?.retryMs ?? LEAVE_RETRY_MS);
      attempts++;
      await this.saveMergingConflicts();
    }
    this.forgetKeptIfSaved();
  }

  private recover(id: string, merged: Diagram): void {
    this.keptId = id;
    if (this.base && sameDiagramContent(merged, this.base)) return this.forgetKeptIfSaved();
    this.local = merged;
    this.heldUntilRetryOrEdit = true;
    this.awaitingCanvasEcho = true;
  }

  private keepIfUnsaved(): void {
    if (!this.leave || !this.dirty || !this.base || !this.local) return;
    this.keptId = this.leave.kept.write(this.base, this.local) ?? this.keptId;
  }

  private forgetKeptIfSaved(): void {
    if (this.dirty || this.keptId === null) return;
    this.leave?.kept.remove(this.keptId);
    this.keptId = null;
    this.heldUntilRetryOrEdit = false;
    if (!this.disposed) this.handlers.onKept?.(false);
  }

  private mergeNewer(remote: Diagram): { merged: Diagram; changedLocal: boolean } | null {
    if (!this.base || !newer(remote.updatedAt, this.base.updatedAt)) return null;
    const local = this.local ?? this.base;
    const merged = mergeDiagrams(this.base, local, remote);
    this.base = remote;
    this.local = merged;
    return { merged, changedLocal: !sameDiagramContent(merged, local) };
  }

  private cancelTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private schedule(): void {
    this.cancelTimer();
    this.timer = setTimeout(() => this.flush(), this.delayMs);
  }

  private flush(): void {
    this.cancelTimer();
    if (this.running || this.disposed || !this.dirty) return;
    this.running = this.save().finally(() => {
      this.running = null;
      if (!this.disposed && !this.failed && this.dirty) this.schedule();
    });
  }

  private async saveMergingConflicts(): Promise<void> {
    for (let round = 0; round < CONFLICT_ROUNDS && this.dirty; round++) {
      const { base } = this;
      await this.save();
      if (this.failed) return;
      if (this.base !== base) this.keepIfUnsaved();
    }
  }

  private async save(): Promise<void> {
    if (!this.base || !this.local) return;
    const sent = this.local;
    this.lastSent = sent;
    this.failed = false;
    if (!this.disposed) this.handlers.onStatus("saving");
    try {
      const outcome = await this.api.save(sent, this.base.updatedAt ?? null);
      if (outcome.status === "conflict") this.resolveConflict(await this.api.load());
      else this.acceptSaved(sent, outcome.updatedAt);
    } catch {
      this.failed = true;
      if (!this.disposed) this.handlers.onStatus("error");
    }
  }

  private resolveConflict(remote: Diagram): void {
    if (this.disposed) {
      this.mergeNewer(remote);
      return;
    }
    this.receive(remote);
    if (!this.dirty) this.handlers.onStatus("saved");
  }

  private acceptSaved(sent: Diagram, updatedAt: string): void {
    if (newer(updatedAt, this.base?.updatedAt)) this.base = { ...sent, updatedAt };
    if (this.disposed) return;
    this.forgetKeptIfSaved();
    this.handlers.onStatus("saved");
    this.handlers.onSaved?.(updatedAt);
  }
}
