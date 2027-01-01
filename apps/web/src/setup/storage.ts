import { CLOUD_IDS, type CloudProvider } from "@bifrost/shared";
import { readLocal, writeLocal } from "../storage";
import { SETUP_STEPS, type SetupStepId } from "./steps";

const SETUP_KEY = "bifrost.setupGuide";

export interface SetupGuideState {
  clouds: CloudProvider[];
  step: SetupStepId;
  complete: boolean;
}

export function readSetup(): SetupGuideState {
  let saved: Partial<Record<keyof SetupGuideState, unknown>> = {};
  try {
    saved = Object(JSON.parse(readLocal(SETUP_KEY) ?? "{}"));
  } catch {
    // Unreadable storage counts as fresh.
  }
  const savedClouds: readonly unknown[] = Array.isArray(saved.clouds) ? saved.clouds : [];
  const clouds = CLOUD_IDS.filter((cloud) => savedClouds.includes(cloud));
  const step = SETUP_STEPS.find(({ id }) => id === saved.step)?.id ?? "welcome";
  return { clouds, step: clouds.length > 0 ? step : "welcome", complete: saved.complete === true };
}

/** Reads again first, so a window never undoes what another one saved. */
export function saveSetup(patch: Partial<SetupGuideState>): void {
  const saved = readSetup();
  writeLocal(SETUP_KEY, JSON.stringify({ ...saved, ...patch, complete: saved.complete || patch.complete === true }));
}
