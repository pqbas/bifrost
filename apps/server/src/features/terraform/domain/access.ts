import type { AccessGrant } from "#server/blocks/model.js";
import { serverBlock } from "#server/blocks/registry.js";
import type { Connection } from "./model.js";

export type { AccessGrant } from "#server/blocks/model.js";

export const accessGrant = (c: Connection): AccessGrant => serverBlock(c.to.kind).terraform.grant(c.to, c.from);
