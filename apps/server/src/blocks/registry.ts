import type { BlockKind, ConnectionKind } from "@bifrost/shared";
import type { NamedNode } from "../features/terraform/domain/model.js";
import { AWS_SERVER_BLOCKS } from "./aws/index.js";
import type { ConnectionHandoff, ConnectionTerraform, ServerBlock, TerraformNeed } from "./model.js";

export const SERVER_BLOCKS: Readonly<Record<BlockKind, ServerBlock>> = { ...AWS_SERVER_BLOCKS };

export const serverBlock = (kind: BlockKind): ServerBlock => SERVER_BLOCKS[kind];

type OwnedConnections = Exclude<ConnectionKind, "access">;

function ownedBy<T>(pick: (block: ServerBlock) => Partial<Record<ConnectionKind, T>> | undefined, kind: OwnedConnections): T {
  for (const block of Object.values(SERVER_BLOCKS)) {
    const found = pick(block)?.[kind];
    if (found) return found;
  }
  throw new Error(`no block owns the ${kind} connection`);
}

export const terraformConnection = (kind: OwnedConnections): ConnectionTerraform => ownedBy((b) => b.terraform.connections, kind);

export const handoffConnection = (kind: OwnedConnections): ConnectionHandoff => ownedBy((b) => b.handoff.connections, kind);

export const usesNeed = (nodes: readonly NamedNode[], need: TerraformNeed): boolean =>
  nodes.some((n) => serverBlock(n.kind).terraform.needs?.includes(need) ?? false);
