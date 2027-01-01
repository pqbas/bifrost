import type { AccessGrant } from "../../../blocks/model.js";
import { serverBlock } from "../../../blocks/registry.js";
import type { Connection } from "./model.js";

export type { AccessGrant } from "../../../blocks/model.js";

export const accessGrant = (c: Connection): AccessGrant => serverBlock(c.to.kind).terraform.grant(c.to, c.from);
