import { checkConnection } from "@bifrost/shared";
import type { FlowEdge, FlowNode } from "../diagram/flow-types";

/** Why a new wire from `source` to `target` cannot be drawn, or null when it can. Same rules as the Terraform generator. */
export function connectionProblem(nodes: readonly FlowNode[], edges: readonly FlowEdge[], source: string, target: string): string | null {
  const from = nodes.find((n) => n.id === source);
  const to = nodes.find((n) => n.id === target);
  if (from?.type !== "block" || to?.type !== "block") return "Solo los bloques se conectan entre sí.";
  if (source !== target && edges.some((e) => e.source === source && e.target === target)) return "Estos bloques ya están conectados.";
  const check = checkConnection({ id: from.id, kind: from.data.kind, properties: from.data.properties }, { id: to.id, kind: to.data.kind, properties: to.data.properties });
  return check.ok ? null : check.reason;
}
