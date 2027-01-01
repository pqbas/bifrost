import type { BlockKind, CloudProvider, ConnectionKind, DiagramNode, TerraformResponse } from "@bifrost/shared";
import type { Item } from "./hcl.js";

export type TerraformProject = TerraformResponse;

export interface NamedNode {
  node: DiagramNode;
  kind: BlockKind;
  label: string;
  tfName: string;
  /** Name of the main resource in its cloud. */
  resourceName: string;
  envPrefix: string;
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
  /** Slug of the project, the prefix of every derived name. */
  project: string;
  /** Clouds where each external service keeps its key, by node id. */
  externalClouds: ReadonlyMap<string, readonly CloudProvider[]>;
}

export interface GenerateOptions {
  projectName?: string;
  code?: CodeLayout;
  /** Generates exactly for these clouds and leaves out the blocks of the others. The clouds of the diagram when absent. */
  clouds?: readonly CloudProvider[];
  /** Types of the resources already deployed, whose providers are declared even if no block needs them. */
  trackedTypes?: readonly string[];
  projectId?: string;
}
