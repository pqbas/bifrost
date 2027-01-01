import type { Value } from "../hcl.js";

export interface RoleCondition {
  title: string;
  /** CEL expression, as a Terraform string that may hold interpolations. */
  expression: string;
}

export type RoleScope =
  | { on: "project"; condition?: RoleCondition }
  | { on: "bucket"; bucket: Value }
  | { on: "topic"; topic: Value }
  | { on: "service"; service: Value }
  | { on: "secret"; secret: Value }
  | { on: "repository"; repository: Value };

/** A role on one place. The generator never widens it. */
export interface GoogleRole {
  role: `roles/${string}`;
  scope: RoleScope;
}
