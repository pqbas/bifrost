import { createRef, useSyncExternalStore } from "react";
import { readSetup, saveSetup } from "./storage";

/** "unopened" means complete when the page loaded and not opened since. */
type GuideState = "unopened" | "launch" | "by-hand" | "closed";

let state: GuideState = readSetup().complete ? "unopened" : "launch";
export const setupGuideButton = createRef<HTMLButtonElement>();

const listeners = new Set<() => void>();

function set(next: GuideState): void {
  state = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function openSetupGuide(): void {
  saveSetup({ step: "welcome" });
  set("by-hand");
}

export const closeSetupGuide = (): void => set("closed");

export const useSetupGuide = (): GuideState => useSyncExternalStore(subscribe, () => state);
