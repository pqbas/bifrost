import { BLOCK_KINDS, BLOCKS, physicalNameOverride, settingsOf, type BlockKind, type SettingsOf } from "@bifrost/shared";
import { attr, block, obj, raw, str, type Item, type Value } from "./hcl.js";
import type { Connection, ConnectionKind, NamedNode, Topology } from "./model.js";

export const outgoing = (t: Topology, n: NamedNode, kind?: ConnectionKind): Connection[] =>
  t.connections.filter((c) => c.from === n && (!kind || c.kind === kind));
export const incoming = (t: Topology, n: NamedNode, kind?: ConnectionKind): Connection[] =>
  t.connections.filter((c) => c.to === n && (!kind || c.kind === kind));

export interface Addressable {
  tfName: string;
}

export const named = (owner: Addressable, suffix: string): Addressable => ({ tfName: `${owner.tfName}${suffix}` });

export const ref = (type: string, n: Addressable, field: string): Value => raw(`${type}.${n.tfName}.${field}`);
export const interp = (type: string, n: Addressable, field: string): string => `\${${type}.${n.tfName}.${field}}`;
export const address = (type: string, n: Addressable): Value => raw(`${type}.${n.tfName}`);
export const resource = (type: string, n: Addressable, body: Item[], suffix = ""): Item =>
  block("resource", [type, `${n.tfName}${suffix}`], body);
export const tags = (name: string): Item => attr("tags", obj([["Name", str(name)]]));

export function fittedName(n: NamedNode, max: number): Value {
  if (physicalNameOverride(n.node.properties)) return str(n.awsName);
  return raw(`trimsuffix(substr("${n.awsName}", 0, ${max}), "-")`);
}

type SettingsAccess = { readonly [K in BlockKind]: (n: NamedNode) => SettingsOf<K> };

export const settings = Object.fromEntries(BLOCK_KINDS.map((kind) => [kind, (n: NamedNode) => settingsOf(kind, n.node.properties)])) as unknown as SettingsAccess;

export const title = (n: NamedNode): string => `${BLOCKS[n.kind].label} "${n.label}"`;
