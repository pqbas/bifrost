import type { AwsConnectionKind } from "@bifrost/shared";
import type { AwsTriggerKind } from "#server/features/handoff/domain/aws/context.js";
import type { Place } from "#server/features/handoff/domain/context.js";
import type { Value } from "#server/features/terraform/domain/hcl.js";
import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import type { OwnConnections } from "../contract/connections.js";
import { BlockHandoff, type ConnectionHandoff } from "../contract/handoff.js";
import { BlockTerraform, type AccessGrantBase, type CommonNeed, type ConnectionTerraform } from "../contract/terraform.js";

export interface AwsAccessGrant extends AccessGrantBase {
  statements: Value[];
  port?: number;
  roles?: never;
}

export type AwsNeed = CommonNeed | "logRetention";

export type AwsTerraformConnections = OwnConnections<AwsConnectionKind, ConnectionTerraform>;

export type AwsHandoffConnections = OwnConnections<AwsConnectionKind, ConnectionHandoff<AwsTriggerKind>>;

export abstract class AwsBlockTerraform extends BlockTerraform<AwsAccessGrant, AwsNeed> {
  declare readonly connections: AwsTerraformConnections;

  declare readonly serviceAccount?: never;

  declare readonly apis?: never;

  readonly privateNetwork: boolean = false;

  readonly roleNoun: string = "task";

  securityGroup(_t: Topology, _n: NamedNode): boolean {
    return false;
  }
}

export abstract class AwsBlockHandoff extends BlockHandoff<AwsTriggerKind> {
  declare readonly connections: AwsHandoffConnections;

  arn(_name: string, _place: Place, _account: string): string {
    return "";
  }
}
