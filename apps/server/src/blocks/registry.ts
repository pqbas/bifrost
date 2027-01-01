import type { BlockKind, ConnectionKind } from "@bifrost/shared";
import type { TriggerKind } from "../features/handoff/domain/context.js";
import type { NamedNode } from "../features/terraform/domain/model.js";
import { AWS_SERVER_BLOCKS } from "./aws/index.js";
import { externalServiceServer } from "./external-service/index.js";
import { GCP_SERVER_BLOCKS } from "./google/index.js";
import type { ConnectionHandoff } from "./contract/handoff.js";
import type { ConnectionTerraform } from "./contract/terraform.js";
import type { ServerBlock, ServerBlocks, TerraformNeed } from "./model.js";

export const SERVER_BLOCKS = { ...AWS_SERVER_BLOCKS, ...GCP_SERVER_BLOCKS, externalService: externalServiceServer } satisfies ServerBlocks;

export const serverBlock = (kind: BlockKind): ServerBlock => SERVER_BLOCKS[kind];

type OwnedConnections = Exclude<ConnectionKind, "access">;

function ownedBy<T>(pick: (block: ServerBlock) => Partial<Record<ConnectionKind, T>>, kind: OwnedConnections): T {
  for (const block of Object.values<ServerBlock>(SERVER_BLOCKS)) {
    const found = pick(block)[kind];
    if (found) return found;
  }
  throw new Error(`no block owns the ${kind} connection`);
}

export const terraformConnection = (kind: OwnedConnections): ConnectionTerraform => ownedBy((b) => b.terraform.connections, kind);

export const handoffConnection = (kind: OwnedConnections): ConnectionHandoff<TriggerKind> => ownedBy((b) => b.handoff.connections, kind);

export const hasNeed = (n: NamedNode, need: TerraformNeed): boolean => serverBlock(n.kind).terraform.needs(n).includes(need);

export const usesNeed = (nodes: readonly NamedNode[], need: TerraformNeed): boolean => nodes.some((n) => hasNeed(n, need));
