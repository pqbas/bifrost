import { useEffect, useState } from "react";
import type { Diagram, TerraformResponse } from "@bifrost/shared";
import { fetchTerraform } from "../diagram/api";

export type TerraformState =
  | { status: "idle" }
  | { status: "loading"; previous: TerraformResponse | null }
  | { status: "ready"; result: TerraformResponse }
  | { status: "error"; message: string; previous: TerraformResponse | null };

const latest = (s: TerraformState): TerraformResponse | null =>
  s.status === "ready" ? s.result : s.status === "idle" ? null : s.previous;

export function useTerraform(projectId: string, diagram: Diagram | null, enabled: boolean, revision = 0, delayMs = 350): TerraformState {
  const [state, setState] = useState<TerraformState>({ status: "idle" });
  const { updatedAt: _ignored, ...content } = diagram ?? { updatedAt: undefined };
  const key = diagram && enabled ? JSON.stringify(content) : null;

  useEffect(() => {
    if (key === null) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setState((s) => ({ status: "loading", previous: latest(s) }));
      fetchTerraform(projectId, JSON.parse(key) as Diagram, controller.signal)
        .then((result) => setState({ status: "ready", result }))
        .catch((err: unknown) => {
          if (controller.signal.aborted) return;
          setState((s) => ({ status: "error", message: err instanceof Error ? err.message : String(err), previous: latest(s) }));
        });
    }, delayMs);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [projectId, key, revision, delayMs]);

  return state;
}

export { latest as latestTerraform };
