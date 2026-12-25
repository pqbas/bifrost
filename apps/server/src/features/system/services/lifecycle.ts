export interface LifecycleDeps {
  /** A Terraform operation is running somewhere. */
  busy: () => boolean;
  /** Called once, when draining and idle. `restart` asks to start the installed version afterwards. */
  stop: (restart: boolean) => void;
  pollMs?: number;
}

/**
 * Lets a newer Bifrost replace this server without ever cutting a deploy short: a drain request only
 * marks the server, and it stops by itself the first moment no Terraform operation is running.
 */
export class ServerLifecycle {
  private restart: boolean | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private stopped = false;

  constructor(private readonly deps: LifecycleDeps) {}

  get draining(): boolean {
    return this.restart !== null;
  }

  drain(restart: boolean): void {
    this.restart = (this.restart ?? false) || restart;
    if (this.tryStop() || this.timer) return;
    this.timer = setInterval(() => void this.tryStop(), this.deps.pollMs ?? 2000);
  }

  private tryStop(): boolean {
    if (this.stopped || this.deps.busy()) return this.stopped;
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.deps.stop(this.restart ?? false);
    return true;
  }
}
