import type { ConnectionKind } from "@bifrost/shared";
import type { ConnectionTerraform } from "../../../blocks/model.js";
import { serverBlock, terraformConnection } from "../../../blocks/registry.js";
import { accessGrant } from "./access.js";
import type { Item } from "./hcl.js";
import type { Connection, NamedNode, Topology } from "./model.js";
import { ingressFromGroup } from "./network.js";

export const accessConnection: ConnectionTerraform = {
  resources: (_t, c) => {
    const port = accessGrant(c).port;
    return port === undefined ? [] : [ingressFromGroup(c, c.to, c.from, port, `From ${c.from.kind} ${c.from.tfName}`)];
  },
  summary: (c) => `${accessGrant(c).summary} for the ${serverBlock(c.from.kind).terraform.roleNoun ?? "task"} role`,
  shapes: (c) => [c.from],
};

const behaviorOf = (kind: ConnectionKind): ConnectionTerraform => (kind === "access" ? accessConnection : terraformConnection(kind));

export const connectionResources = (t: Topology, c: Connection): Item[] => behaviorOf(c.kind).resources(t, c);

export const connectionSummary = (c: Connection): string => `${c.from.label} -> ${c.to.label}: ${behaviorOf(c.kind).summary(c)}`;

export const nodesShapedBy = (c: Connection): NamedNode[] => behaviorOf(c.kind).shapes(c);
