import { mergeDiagrams, sameDiagramContent, type Diagram } from "@bifrost/shared";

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
}

const newer = (candidate: string | undefined, than: string | undefined): boolean => !than || (candidate !== undefined && candidate > than);

export class DiagramSync {
  private base: Diagram | null = null;
  private local: Diagram | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private saving = false;
  private failed = false;
  private disposed = false;

  constructor(
    private readonly api: SyncApi,
    private readonly handlers: SyncHandlers,
    private readonly delayMs = 500,
  ) {}

  async start(): Promise<void> {
    try {
      const diagram = await this.api.load();
      if (this.disposed) return;
      this.base = diagram;
      this.local = diagram;
      this.handlers.onRemote(diagram, true);
    } catch (err) {
      if (!this.disposed) this.handlers.onLoadError(err instanceof Error ? err.message : String(err));
    }
  }

  get dirty(): boolean {
    return this.base !== null && this.local !== null && !sameDiagramContent(this.local, this.base);
  }

  setLocal(diagram: Diagram): void {
    if (!this.base || this.disposed) return;
    this.local = diagram;
    this.failed = false;
    if (this.dirty) this.schedule();
    else this.cancelTimer();
  }

  receive(remote: Diagram): void {
    if (!this.base || this.disposed || !newer(remote.updatedAt, this.base.updatedAt)) return;
    const local = this.local ?? this.base;
    const merged = mergeDiagrams(this.base, local, remote);
    this.base = remote;
    this.local = merged;
    if (!sameDiagramContent(merged, local)) this.handlers.onRemote(merged, false);
    if (this.dirty) this.schedule();
  }

  dispose(): void {
    this.disposed = true;
    this.cancelTimer();
    if (this.dirty && this.local && !this.saving) void this.api.save(this.local, this.base?.updatedAt ?? null).catch(() => undefined);
  }

  private cancelTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private schedule(): void {
    this.cancelTimer();
    this.timer = setTimeout(() => void this.flush(), this.delayMs);
  }

  private async flush(): Promise<void> {
    this.timer = null;
    if (this.saving || this.disposed || !this.dirty || !this.base || !this.local) return;
    this.saving = true;
    this.handlers.onStatus("saving");
    const sent = this.local;
    try {
      const outcome = await this.api.save(sent, this.base.updatedAt ?? null);
      if (outcome.status === "conflict") {
        this.receive(await this.api.load());
      } else {
        if (newer(outcome.updatedAt, this.base.updatedAt)) this.base = { ...sent, updatedAt: outcome.updatedAt };
        this.handlers.onStatus("saved");
        this.handlers.onSaved?.(outcome.updatedAt);
      }
    } catch {
      this.failed = true;
      this.handlers.onStatus("error");
    } finally {
      this.saving = false;
      if (!this.failed && this.dirty) this.schedule();
    }
  }
}
