import type { DeployService } from "./deploy-service.js";
import type { DeployEvent } from "./run-feed.js";

export const PENDING_EVENTS_LIMIT = 500;

/** The feed groups log lines in batches, so counting batches would let thousands of lines pile up. */
const costOf = (event: DeployEvent): number => (event.name === "log" ? Math.max(1, event.data.lines.length) : 1);

/** What one client still has to receive of a deploy. Past the limit, the backlog is replaced by the current state. */
export class LiveDeploy {
  private queue: DeployEvent[] = [];
  private needsResync = true;
  readonly close: () => void;

  constructor(
    private readonly deploy: Pick<DeployService, "open" | "status" | "log">,
    private readonly projectId: string,
    wake: () => void,
  ) {
    this.close = deploy.open(projectId, (event) => {
      this.add(event);
      wake();
    });
  }

  async next(): Promise<DeployEvent[]> {
    return this.needsResync ? this.resync() : this.queue.splice(0, 1);
  }

  private add(event: DeployEvent): void {
    if (this.needsResync) return;
    this.queue.push(event);
    if (this.queue.reduce((total, queued) => total + costOf(queued), 0) <= PENDING_EVENTS_LIMIT) return;
    this.queue = [];
    this.needsResync = true;
  }

  private async resync(): Promise<DeployEvent[]> {
    for (;;) {
      this.needsResync = false;
      this.queue = [];
      const status = await this.deploy.status(this.projectId);
      // The captured log already holds the lines that are queued at that moment.
      const log = await this.deploy.log(this.projectId, () => (this.queue = this.queue.filter((event) => event.name !== "log")));
      if (this.needsResync) continue;
      return [{ name: "status", data: status }, ...(log ? [{ name: "log" as const, data: { ...log, reset: true } }] : [])];
    }
  }
}
