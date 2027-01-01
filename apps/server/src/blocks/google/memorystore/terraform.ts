import { attr, bool, num, str, type Item } from "#server/features/terraform/domain/hcl.js";
import { DEFAULT_NETWORK } from "#server/features/terraform/domain/google/compute.js";
import { GCP_REGION, partSecretId, PROJECT_REF } from "#server/features/terraform/domain/google/names.js";
import { googleResource, secretFullName, secretResource } from "#server/features/terraform/domain/google/resources.js";
import { notInUse } from "#server/features/terraform/domain/google/warnings.js";
import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { ref, settings, title } from "#server/features/terraform/domain/topology.js";
import { GoogleBlockTerraform, type GoogleAccessGrant } from "../contract.js";
import type { Output } from "#server/blocks/contract/terraform.js";

class MemorystoreTerraform extends GoogleBlockTerraform {
  resources(t: Topology, n: NamedNode): Item[] {
    const s = settings.memorystore(n);
    const auth = this.authOf(n);
    return [
      googleResource("google_redis_instance", n.tfName, [
        attr("name", str(n.resourceName)),
        attr("region", GCP_REGION),
        attr("tier", str(s.tier === "standard" ? "STANDARD_HA" : "BASIC")),
        attr("memory_size_gb", num(s.memorySizeGb)),
        attr("redis_version", str(`REDIS_${s.redisVersion.replace(".", "_").toUpperCase()}`)),
        attr("auth_enabled", bool(true)),
        attr("authorized_network", str(`projects/${PROJECT_REF}/global/networks/${DEFAULT_NETWORK}`)),
        attr("deletion_protection", bool(false)),
      ]),
      secretResource(auth, partSecretId(t, n, "auth")),
      googleResource("google_secret_manager_secret_version", auth, [attr("secret", secretFullName(auth)), attr("secret_data", ref("google_redis_instance", n, "auth_string"))]),
    ];
  }

  outputs(n: NamedNode): Output[] {
    return [{ suffix: "host", value: ref("google_redis_instance", n, "host"), description: `Private host of ${n.label}` }];
  }

  override warnings(t: Topology, n: NamedNode): string[] {
    return [...notInUse(t, n), `${title(n)}: it uses the network named default, which must exist in the Google Cloud project.`];
  }

  override grant(to: NamedNode): GoogleAccessGrant {
    return {
      roles: [{ role: "roles/secretmanager.secretAccessor", scope: { on: "secret", secret: secretFullName(this.authOf(to)) } }],
      env: [
        [`${to.envPrefix}_HOST`, ref("google_redis_instance", to, "host")],
        [`${to.envPrefix}_PORT`, ref("google_redis_instance", to, "port")],
        [`${to.envPrefix}_AUTH_SECRET_NAME`, secretFullName(this.authOf(to))],
      ],
      summary: "read access to its AUTH string + host and port env vars",
    };
  }

  apis(): readonly string[] {
    return ["redis", "compute", "secretmanager"];
  }

  private authOf(n: NamedNode): string {
    return `${n.tfName}__auth`;
  }
}

export const memorystoreTerraform = new MemorystoreTerraform();
