import { useSyncExternalStore } from "react";
import type { DeployKind, DeployRun, LogLine, RunStatus, RunStep, StepId } from "@bifrost/shared";

const TITLES: Record<StepId, (kind: DeployKind) => string> = {
  prepare: () => "Prepare",
  init: () => "terraform init",
  validate: () => "terraform validate",
  plan: (k) => (k === "destroy" ? "terraform plan -destroy" : "terraform plan"),
  review: () => "Plan review",
  apply: (k) => (k === "destroy" ? "terraform destroy" : "terraform apply"),
  outputs: (k) => (k === "destroy" ? "Read state" : "Read outputs"),
};

export const stepTitle = (id: StepId, kind: DeployKind): string => TITLES[id](kind);

export function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}m ${s % 60}s` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

export function stepElapsed(step: RunStep, now: number): string | null {
  if (!step.startedAt) return null;
  const end = step.finishedAt ? Date.parse(step.finishedAt) : now;
  return duration(end - Date.parse(step.startedAt));
}

export function runElapsed(run: DeployRun, now: number): string {
  return duration((run.finishedAt ? Date.parse(run.finishedAt) : now) - Date.parse(run.createdAt));
}

export function linesByStep(lines: LogLine[]): Map<StepId, LogLine[]> {
  const map = new Map<StepId, LogLine[]>();
  for (const l of lines) {
    const list = map.get(l.step) ?? [];
    list.push(l);
    map.set(l.step, list);
  }
  return map;
}

export const isLive = (run: DeployRun | null | undefined): boolean => run?.status === "running";

const STATUS_TEXT: Record<RunStatus, (kind: DeployKind) => string> = {
  running: (k) => (k === "destroy" ? "Destroying" : "Deploying"),
  review: () => "Awaiting review",
  succeeded: (k) => (k === "destroy" ? "Destroyed" : "Deployed"),
  failed: () => "Failed",
  cancelled: () => "Cancelled",
  discarded: () => "Discarded",
};

export const runStatusText = (run: DeployRun): string => STATUS_TEXT[run.status](run.kind);

export function runWhen(run: DeployRun): string {
  const d = new Date(run.createdAt);
  return d.toLocaleString("en-US", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

const TICK_MS = 1000;
let now = Date.now();
let timer: ReturnType<typeof setInterval> | null = null;
const tickers = new Set<() => void>();

function subscribeClock(listener: () => void): () => void {
  tickers.add(listener);
  if (!timer) {
    now = Date.now();
    queueMicrotask(listener);
    timer = setInterval(() => {
      now = Date.now();
      for (const t of tickers) t();
    }, TICK_MS);
  }
  return () => {
    tickers.delete(listener);
    if (tickers.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

const noop = (): (() => void) => () => undefined;

export function useNow(live: boolean): number {
  return useSyncExternalStore(live ? subscribeClock : noop, () => (live ? now : 0));
}
