import { physicalNameOverride } from "@bifrost/shared";
import { attr, obj, raw, str, type Item, type Value } from "../hcl.js";
import type { NamedNode } from "../model.js";

export const tags = (name: string): Item => attr("tags", obj([["Name", str(name)]]));

export function fittedName(n: NamedNode, max: number): Value {
  if (physicalNameOverride(n.node.properties)) return str(n.resourceName);
  return raw(`trimsuffix(substr("${n.resourceName}", 0, ${max}), "-")`);
}
