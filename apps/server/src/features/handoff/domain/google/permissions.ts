import type { AccessGrant } from "../../../../blocks/model.js";
import type { PermissionFact } from "../context.js";

export function googlePermissions({ roles = [] }: AccessGrant, on: string): PermissionFact[] {
  return roles.map(({ role }) => ({ sid: role.replace("roles/", ""), actions: [role], on }));
}
