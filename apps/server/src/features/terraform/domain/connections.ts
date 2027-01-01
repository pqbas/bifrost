import type { ConnectionKind } from "@bifrost/shared";
import type { ConnectionTerraform } from "../../../blocks/contract/terraform.js";
import { terraformProviderOf } from "../../../blocks/providers.js";
import { terraformConnection } from "../../../blocks/registry.js";
import { accessGrant } from "./access.js";
import type { Item } from "./hcl.js";
import type { Connection, NamedNode, Topology } from "./model.js";

export const accessConnection: ConnectionTerraform = {
  resources: (_t, c) => terraformProviderOf(c.from.kind).accessResources(c),
  summary: (c) => `${accessGrant(c).summary} ${terraformProviderOf(c.from.kind).granteeText(c.from)}`,
  shapes: (c) => [c.from],
};

const behaviorOf = (kind: ConnectionKind): ConnectionTerraform => (kind === "access" ? accessConnection : terraformConnection(kind));

export const connectionResources = (t: Topology, c: Connection): Item[] => behaviorOf(c.kind).resources(t, c);

export const connectionSummary = (c: Connection): string => `${c.from.label} -> ${c.to.label}: ${behaviorOf(c.kind).summary(c)}`;

export const nodesShapedBy = (c: Connection): NamedNode[] => behaviorOf(c.kind).shapes(c);
