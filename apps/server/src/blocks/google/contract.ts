import type { GoogleConnectionKind } from "@bifrost/shared";
import type { GoogleTriggerKind } from "#server/features/handoff/domain/google/context.js";
import type { GoogleRole } from "#server/features/terraform/domain/google/model.js";
import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import type { OwnConnections } from "../contract/connections.js";
import { BlockHandoff, type ConnectionHandoff } from "../contract/handoff.js";
import { BlockTerraform, type AccessGrantBase, type CommonNeed, type ConnectionTerraform } from "../contract/terraform.js";

export interface GoogleAccessGrant extends AccessGrantBase {
  roles: GoogleRole[];
  statements?: never;
  port?: never;
}

export type GoogleNeed = CommonNeed | "googleBuild" | "googleBeta";

export type GoogleTerraformConnections = OwnConnections<GoogleConnectionKind, ConnectionTerraform>;

export type GoogleHandoffConnections = OwnConnections<GoogleConnectionKind, ConnectionHandoff<GoogleTriggerKind>>;

export abstract class GoogleBlockTerraform extends BlockTerraform<GoogleAccessGrant, GoogleNeed> {
  declare readonly connections: GoogleTerraformConnections;

  declare readonly securityGroup?: never;

  declare readonly privateNetwork?: never;

  declare readonly roleNoun?: never;

  abstract apis(t: Topology, n: NamedNode): readonly string[];

  serviceAccount(_t: Topology, _n: NamedNode): boolean {
    return false;
  }
}

export abstract class GoogleBlockHandoff extends BlockHandoff<GoogleTriggerKind> {
  declare readonly connections: GoogleHandoffConnections;

  declare readonly arn?: never;
}
