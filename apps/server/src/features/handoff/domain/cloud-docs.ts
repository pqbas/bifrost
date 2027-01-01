import type { AccessGrant } from "#server/blocks/model.js";
import type { NamedNode } from "#server/features/terraform/domain/model.js";
import type { PermissionFact, Place } from "./context.js";

/** What each cloud says about itself in the handoff documents. */
export interface CloudDocs {
  /** Where a block is, one line per fact. */
  location(n: NamedNode, place: Place): string[];
  permissionNoun: string;
  permissions(grant: AccessGrant, on: string): PermissionFact[];
  /** Region line of the project document. `alone` when no other cloud has one. */
  regionLine(place: Place, alone: boolean): string;
}
