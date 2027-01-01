import { AGENT_ACTIVE_MS } from "@bifrost/shared";
import { replacesLastAction, type AgentAction, type AgentSession, type AgentStatus } from "./domain.js";

const FORGET_AFTER_MS = 10 * 60_000;

export type Clock = () => Date;

export class AgentPresence {
  private readonly sessions = new Map<string, AgentSession>();
  private lastAction: AgentAction | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly clock: Clock = () => new Date(),
    readonly activeWindowMs: number = AGENT_ACTIVE_MS,
  ) {}

  seen(id: string, client: string | null): void {
    const now = this.clock();
    const known = this.sessions.get(id);
    this.sessions.set(id, { id, client: client ?? known?.client ?? null, connectedAt: known?.connectedAt ?? now, lastSeenAt: now });
    this.changed();
  }

  act(action: Omit<AgentAction, "at">): void {
    const now = this.clock();
    if (!replacesLastAction(action, this.lastAction, now)) return;
    this.lastAction = { ...action, at: now };
    this.changed();
  }

  leave(id: string): void {
    if (this.sessions.delete(id)) this.changed();
  }

  status(): AgentStatus {
    const now = this.clock();
    for (const [id, s] of this.sessions) if (now.getTime() - s.lastSeenAt.getTime() > FORGET_AFTER_MS) this.sessions.delete(id);
    const sessions = [...this.sessions.values()]
      .sort((a, b) => b.lastSeenAt.getTime() - a.lastSeenAt.getTime())
      .map((s) => ({ ...s, active: now.getTime() - s.lastSeenAt.getTime() <= this.activeWindowMs }));
    return { now, activeWindowMs: this.activeWindowMs, sessions, lastAction: this.lastAction };
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }
}
