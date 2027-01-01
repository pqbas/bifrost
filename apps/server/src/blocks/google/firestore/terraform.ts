import { attr, str, type Item } from "#server/features/terraform/domain/hcl.js";
import { GCP_REGION, PROJECT_REF } from "#server/features/terraform/domain/google/names.js";
import { googleResource } from "#server/features/terraform/domain/google/resources.js";
import { notInUse } from "#server/features/terraform/domain/google/warnings.js";
import { ref } from "#server/features/terraform/domain/topology.js";
import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { GoogleBlockTerraform, type GoogleAccessGrant } from "../contract.js";
import type { Output } from "#server/blocks/contract/terraform.js";

class FirestoreTerraform extends GoogleBlockTerraform {
  resources(_t: Topology, n: NamedNode): Item[] {
    return [
      googleResource("google_firestore_database", n.tfName, [
        attr("name", str(n.resourceName)),
        attr("location_id", GCP_REGION),
        attr("type", str("FIRESTORE_NATIVE")),
        attr("delete_protection_state", str("DELETE_PROTECTION_DISABLED")),
        attr("deletion_policy", str("DELETE")),
      ]),
    ];
  }

  outputs(n: NamedNode): Output[] {
    return [{ suffix: "database", value: ref("google_firestore_database", n, "name"), description: `Firestore database of ${n.label}` }];
  }

  override warnings(t: Topology, n: NamedNode): string[] {
    return notInUse(t, n);
  }

  override grant(to: NamedNode): GoogleAccessGrant {
    return {
      roles: [
        {
          role: "roles/datastore.user",
          scope: {
            on: "project",
            condition: { title: `Only ${to.tfName}`, expression: `resource.name == "projects/${PROJECT_REF}/databases/\${google_firestore_database.${to.tfName}.name}"` },
          },
        },
      ],
      env: [[`${to.envPrefix}_DATABASE`, ref("google_firestore_database", to, "name")]],
      summary: "roles/datastore.user on this database + database env var",
    };
  }

  apis(): readonly string[] {
    return ["firestore"];
  }
}

export const firestoreTerraform = new FirestoreTerraform();
