import type { BlockKind, ConnectionKind, DiagramNode, TerraformResponse } from "@bifrost/shared";
import type { Item } from "./hcl.js";

export type TerraformProject = TerraformResponse;

export interface NamedNode {
  node: DiagramNode;
  kind: BlockKind;
  label: string;
  tfName: string;
  awsName: string;
  envPrefix: string;
  statementId: string;
}

export { COMPUTE_KINDS, isCompute, type ComputeKind, type ConnectionKind } from "@bifrost/shared";

export interface Connection {
  kind: ConnectionKind;
  from: NamedNode;
  to: NamedNode;
  edgeIds: string[];
  tfName: string;
}

export interface Rejection {
  message: string;
  nodeIds: string[];
  edgeIds: string[];
}

export interface Chunk {
  items: Item[];
  nodeIds: string[];
  edgeIds: string[];
}

export interface CodeFolder {
  slug: string;
  files?: readonly string[];
}

export type CodeLayout = ReadonlyMap<string, CodeFolder>;

export interface Topology {
  connections: Connection[];
  code: CodeLayout;
}

export interface GenerateOptions {
  projectName?: string;
  code?: CodeLayout;
}
