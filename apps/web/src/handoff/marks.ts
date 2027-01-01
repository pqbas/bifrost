import type { FlowNode } from "../diagram/flow-types";

export const PLACEHOLDER_CLASS = "hf-placeholder";

export function decoratePlaceholders(nodes: FlowNode[], ids: ReadonlySet<string>): FlowNode[] {
  if (!ids.size) return nodes;
  return nodes.map((n) => (n.type === "block" && ids.has(n.id) ? { ...n, className: [n.className, PLACEHOLDER_CLASS].filter(Boolean).join(" ") } : n));
}
