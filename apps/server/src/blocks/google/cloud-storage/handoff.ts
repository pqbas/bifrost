import { physicalNameOverride } from "@bifrost/shared";
import { settings } from "#server/features/terraform/domain/topology.js";
import { physical, title } from "#server/features/handoff/domain/context.js";
import { GCP_PROJECT_TEXT } from "#server/features/handoff/domain/google/context.js";
import { bullet, code, type DocInput } from "#server/features/handoff/domain/doc-kit.js";
import { configDoc } from "../docs.js";
import type { NamedNode } from "#server/features/terraform/domain/model.js";
import { GoogleBlockHandoff } from "../contract.js";
import type { EnvMeanings } from "#server/blocks/contract/handoff.js";

class CloudStorageHandoff extends GoogleBlockHandoff {
  override readonly buildRank = 0;

  doc(input: DocInput): string {
    const s = settings.cloudStorage(input.n);
    return configDoc(input, {
      what: "Private bucket. Public access is blocked for everything in it.",
      facts: [bullet("Storage class", code(s.storageClass)), bullet("Versioning", s.versioning ? "on" : "off")],
      idle: "Nothing in the diagram uses it yet.",
      notes: ["To let a person upload or download without a login, create a signed URL from the code.", "Destroying the project deletes the bucket with all its objects."],
      decisions: ["Define the folders and names of the objects", "Decide when old objects are deleted or moved to a cheaper class", "Decide which origins can upload from a browser (CORS)"],
    });
  }

  summary(): string {
    return "Object names and retention to define.";
  }

  override physicalName(n: NamedNode): string | undefined {
    return (physicalNameOverride(n.node.properties) ? undefined : `${GCP_PROJECT_TEXT}-${n.resourceName}`);
  }

  override env(): EnvMeanings {
    return { BUCKET: (to, place) => ({ meaning: `Name of the bucket ${title(to)}`, example: physical(to, place) }) };
  }
}

export const cloudStorageHandoff = new CloudStorageHandoff();
