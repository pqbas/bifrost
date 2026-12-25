import { useEffect, useState, useSyncExternalStore } from "react";
import { AGENT_STATUS_EVENT, type AgentStatusResponse } from "@bifrost/shared";
import { agentEventsUrl } from "./api";
import { openEventStream, type EventStream } from "../http";

const RECONNECT_MS = 3000;
const TICK_MS = 5000;

interface AgentState {
  status: AgentStatusResponse | null;
  clockSkewMs: number;
  dialogOpen: boolean;
}

let state: AgentState = { status: null, clockSkewMs: 0, dialogOpen: false };
const listeners = new Set<() => void>();
let source: EventStream | null = null;

function set(next: Partial<AgentState>): void {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

function connect(): void {
  source = openEventStream(agentEventsUrl(), {
    reconnectMs: RECONNECT_MS,
    on: {
      [AGENT_STATUS_EVENT]: (raw) => {
        const status = JSON.parse(raw) as AgentStatusResponse;
        set({ status, clockSkewMs: Date.now() - Date.parse(status.now) });
      },
    },
  });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!source) connect();
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    source?.close();
    source = null;
  };
}

export const openAgentDialog = (): void => set({ dialogOpen: true });
export const closeAgentDialog = (): void => set({ dialogOpen: false });

export const useAgentState = (): AgentState => useSyncExternalStore(subscribe, () => state);

export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(t);
  }, []);
  return now;
}

export interface AgentView {
  connected: boolean;
  client: string | null;
  lastSeenAgoMs: number | null;
  lastAction: (NonNullable<AgentStatusResponse["lastAction"]> & { agoMs: number }) | null;
}

export function agentView({ status, clockSkewMs }: AgentState, now: number): AgentView {
  const serverNow = now - clockSkewMs;
  const latest = status?.sessions[0] ?? null;
  const lastSeenAgoMs = latest ? Math.max(0, serverNow - Date.parse(latest.lastSeenAt)) : null;
  const action = status?.lastAction ?? null;
  return {
    connected: lastSeenAgoMs !== null && status !== null && lastSeenAgoMs <= status.activeWindowMs,
    client: latest?.client ?? null,
    lastSeenAgoMs,
    lastAction: action && { ...action, agoMs: Math.max(0, serverNow - Date.parse(action.at)) },
  };
}

export function agoText(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 5) return "hace un momento";
  if (s < 60) return `hace ${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `hace ${m} min`;
  return `hace ${Math.round(m / 60)} h`;
}
