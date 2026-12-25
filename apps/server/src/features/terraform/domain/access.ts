import type { AccessGrant } from "../../../blocks/model.js";
import { serverBlock } from "../../../blocks/registry.js";
import type { Connection } from "./model.js";

export type { AccessGrant } from "../../../blocks/model.js";

export function accessGrant(c: Connection): AccessGrant {
  const grant = serverBlock(c.to.kind).terraform.grant;
  if (!grant) throw new Error(`no access grant for ${c.to.kind}`);
  return grant(c.to);
}
