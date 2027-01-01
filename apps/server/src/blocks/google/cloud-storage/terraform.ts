import { attr, block, bool, str, type Item } from "../../../features/terraform/domain/hcl.js";
import { bucketName, GCP_REGION } from "../../../features/terraform/domain/google/names.js";
import { googleResource } from "../../../features/terraform/domain/google/resources.js";
import { notInUse } from "../../../features/terraform/domain/google/warnings.js";
import { ref, settings } from "../../../features/terraform/domain/topology.js";
import type { NamedNode, Topology } from "../../../features/terraform/domain/model.js";
import { GoogleBlockTerraform, type GoogleAccessGrant } from "../contract.js";
import type { Output } from "../../contract/terraform.js";

class CloudStorageTerraform extends GoogleBlockTerraform {
  resources(_t: Topology, n: NamedNode): Item[] {
    const s = settings.cloudStorage(n);
    return [
      googleResource("google_storage_bucket", n.tfName, [
        attr("name", bucketName(n)),
        attr("location", GCP_REGION),
        attr("storage_class", str(s.storageClass)),
        attr("force_destroy", bool(true)),
        attr("uniform_bucket_level_access", bool(true)),
        attr("public_access_prevention", str("enforced")),
        block("versioning", [], [attr("enabled", bool(s.versioning))]),
      ]),
    ];
  }

  outputs(n: NamedNode): Output[] {
    return [{ suffix: "bucket", value: ref("google_storage_bucket", n, "name"), description: `Bucket of ${n.label}` }];
  }

  override warnings(t: Topology, n: NamedNode): string[] {
    return notInUse(t, n);
  }

  override grant(to: NamedNode): GoogleAccessGrant {
    return {
      roles: [{ role: "roles/storage.objectUser", scope: { on: "bucket", bucket: ref("google_storage_bucket", to, "name") } }],
      env: [[`${to.envPrefix}_BUCKET`, ref("google_storage_bucket", to, "name")]],
      summary: "roles/storage.objectUser on the bucket + bucket name env var",
    };
  }

  apis(): readonly string[] {
    return ["storage"];
  }
}

export const cloudStorageTerraform = new CloudStorageTerraform();
