import type { AccessGrant } from "#server/blocks/model.js";
import type { Value } from "#server/features/terraform/domain/hcl.js";
import type { PermissionFact } from "../context.js";

function textOf(v: Value | undefined): string[] {
  if (!v) return [];
  if (v.k === "str" || v.k === "raw") return [v.v];
  if (v.k === "list") return v.items.flatMap(textOf);
  return [];
}

function entry(v: Value, key: string): Value | undefined {
  return v.k === "obj" ? v.entries.find(([k]) => k === key)?.[1] : undefined;
}

export function awsPermissions({ statements = [] }: AccessGrant, on: string): PermissionFact[] {
  return statements.map((s) => ({ sid: textOf(entry(s, "Sid"))[0] ?? "", actions: textOf(entry(s, "Action")), on }));
}
