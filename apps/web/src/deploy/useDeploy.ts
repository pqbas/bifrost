import { useSyncExternalStore } from "react";
import { deployStoreFor, type DeploySnapshot, type DeployStore } from "./store";

export function useDeploy(projectId: string): { store: DeployStore; state: DeploySnapshot } {
  const store = deployStoreFor(projectId);
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);
  return { store, state };
}
