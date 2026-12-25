import "./deploy.css";
import { BLOCKS, blockDeployMarks, type BlockDeployMark, type DeployRun, type Diagram } from "@bifrost/shared";
import type { FlowEdge, FlowNode } from "../diagram/flow-types";

export type DeployMarks = { marks: Map<string, BlockDeployMark>; review: boolean } | null;

export function deployMarksOf(run: DeployRun | null, visible: boolean): DeployMarks {
  if (!visible || !run?.plan || run.status === "discarded" || run.plan.resources.length === 0) return null;
  return { marks: blockDeployMarks(run), review: run.status === "review" };
}

function markClass(mark: BlockDeployMark | undefined, review: boolean): string {
  if (!mark) return review ? "dp-dim" : "";
  if (mark.phase === "plan") return `dp-mark dp-plan-${mark.action}`;
  return `dp-mark dp-${mark.status}${mark.kind === "destroy" ? " dp-destroying" : ""}`;
}

const joinClass = (base: string | undefined, extra: string): string => [base, extra].filter(Boolean).join(" ");

export function decorateNodes(nodes: FlowNode[], marks: DeployMarks): FlowNode[] {
  if (!marks) return nodes;
  return nodes.map((n) => (n.type === "block" ? { ...n, className: joinClass(n.className, markClass(marks.marks.get(n.id), marks.review)) } : n));
}

export function decorateEdges(edges: FlowEdge[], marks: DeployMarks): FlowEdge[] {
  if (!marks) return edges;
  return edges.map((e) => ({ ...e, className: joinClass(e.className, markClass(marks.marks.get(e.id), marks.review)) }));
}

export function deployLabels(diagram: Diagram | null): Map<string, string> {
  const labels = new Map<string, string>();
  for (const n of diagram?.nodes ?? []) labels.set(n.id, n.name?.trim() || BLOCKS[n.kind]?.label || n.kind);
  for (const e of diagram?.edges ?? []) labels.set(e.id, `${labels.get(e.source) ?? "?"} → ${labels.get(e.target) ?? "?"}`);
  return labels;
}
