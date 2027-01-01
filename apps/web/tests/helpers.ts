import type { BlockKind, BlockProperties, DeployRun, PlannedResource } from "@bifrost/shared";
import type { FlowEdge, FlowNode } from "../src/diagram/flow-types";

export function block(id: string, kind: BlockKind, extra: { name?: string; properties?: BlockProperties; className?: string } = {}): FlowNode {
  const { className, ...data } = extra;
  return { id, type: "block", position: { x: 0, y: 0 }, data: { kind, ...data }, ...(className ? { className } : {}) };
}

export function zone(id: string, title = "Zona"): FlowNode {
  return { id, type: "zone", position: { x: 0, y: 0 }, data: { title } };
}

export function wire(id: string, source: string, target: string, className?: string): FlowEdge {
  return { id, type: "wire", source, target, data: {}, ...(className ? { className } : {}) };
}

export function resource(address: string, action: PlannedResource["action"], ids: { nodes?: string[]; edges?: string[] }, status: PlannedResource["status"] = null): PlannedResource {
  return { address, type: address.split(".")[0] ?? address, action, nodeIds: ids.nodes ?? [], edgeIds: ids.edges ?? [], status };
}

export function run(overrides: Partial<DeployRun> = {}): DeployRun {
  return {
    id: "run-1",
    kind: "deploy",
    status: "running",
    steps: [],
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    finishedAt: null,
    profile: "default",
    region: "us-east-1",
    account: "123456789012",
    arn: "arn:aws:iam::123456789012:user/dev",
    clouds: ["aws"],
    gcp: null,
    plan: null,
    diagnostics: [],
    outputs: [],
    error: null,
    cancelRequested: false,
    adoption: null,
    ...overrides,
  };
}

export const plan = (resources: PlannedResource[]): DeployRun["plan"] => ({ add: 0, change: 0, destroy: 0, resources });
