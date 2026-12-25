import { useSyncExternalStore } from "react";
import type { HandoffBlock, HandoffResponse } from "@bifrost/shared";
import { fetchHandoff } from "./api";

export interface HandoffSnapshot {
  data: HandoffResponse | null;
  error: string | null;
  loading: boolean;
}

export class HandoffStore {
  private snapshot: HandoffSnapshot = { data: null, error: null, loading: false };
  private readonly listeners = new Set<() => void>();
  private request = 0;

  constructor(private readonly projectId: string) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    if (this.listeners.size === 1) {
      window.addEventListener("focus", this.refresh);
      this.refresh();
    }
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) window.removeEventListener("focus", this.refresh);
    };
  };

  readonly getSnapshot = (): HandoffSnapshot => this.snapshot;

  readonly refresh = (): void => {
    const request = ++this.request;
    this.set({ loading: true });
    fetchHandoff(this.projectId).then(
      (data) => request === this.request && this.set({ data, error: null, loading: false }),
      (err: unknown) => request === this.request && this.set({ error: err instanceof Error ? err.message : String(err), loading: false }),
    );
  };

  private set(patch: Partial<HandoffSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const l of this.listeners) l();
  }
}

const stores = new Map<string, HandoffStore>();

export function handoffStoreFor(projectId: string): HandoffStore {
  let store = stores.get(projectId);
  if (!store) {
    store = new HandoffStore(projectId);
    stores.set(projectId, store);
  }
  return store;
}

export function useHandoff(projectId: string): { store: HandoffStore; state: HandoffSnapshot } {
  const store = handoffStoreFor(projectId);
  return { store, state: useSyncExternalStore(store.subscribe, store.getSnapshot) };
}

export const placeholderIds = (data: HandoffResponse | null): Set<string> =>
  new Set((data?.blocks ?? []).filter((b) => b.placeholder).map((b) => b.nodeId));

export const blockHandoff = (data: HandoffResponse | null, nodeId: string): HandoffBlock | undefined => data?.blocks.find((b) => b.nodeId === nodeId);
