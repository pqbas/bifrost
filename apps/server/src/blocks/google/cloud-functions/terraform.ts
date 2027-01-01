import { attr, block, bool, num, obj, str, type Item } from "#server/features/terraform/domain/hcl.js";
import { BUILD_APIS, BUILD_READY, buildAccount, buildBucket, buildRepository, sourceArchive, sourceObject } from "#server/features/terraform/domain/google/build.js";
import { behindBalancer, DEFAULT_NETWORK, googleEnvironment, invokerRole, joinsNetwork, serviceUrl } from "#server/features/terraform/domain/google/compute.js";
import { serviceAccount } from "#server/features/terraform/domain/google/iam.js";
import { GCP_REGION } from "#server/features/terraform/domain/google/names.js";
import { accountEmail, googleResource } from "#server/features/terraform/domain/google/resources.js";
import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { settings } from "#server/features/terraform/domain/topology.js";
import { GoogleBlockTerraform, type GoogleAccessGrant, type GoogleNeed } from "../contract.js";
import type { Output } from "#server/blocks/contract/terraform.js";

class CloudFunctionsTerraform extends GoogleBlockTerraform {
  resources(t: Topology, n: NamedNode): Item[] {
    const s = settings.cloudFunctions(n);
    const env = googleEnvironment(t, n, s.environment);
    return [
      serviceAccount(t, n),
      ...sourceArchive(t, n),
      googleResource(
        "google_cloudfunctions2_function",
        n.tfName,
        [
          attr("name", str(n.resourceName)),
          attr("location", GCP_REGION),
          block("build_config", [], [
            attr("runtime", str(s.runtime)),
            attr("entry_point", str(s.entryPoint)),
            attr("service_account", buildAccount),
            attr("docker_repository", buildRepository),
            block("source", [], [block("storage_source", [], [attr("bucket", buildBucket), attr("object", sourceObject(n))])]),
          ]),
          block("service_config", [], [
            attr("service_account_email", accountEmail(n)),
            attr("available_memory", str(`${s.memoryMb}Mi`)),
            attr("timeout_seconds", num(s.timeoutSeconds)),
            attr("max_instance_count", num(s.maxInstances)),
            attr("ingress_settings", str(behindBalancer(t, n) ? "ALLOW_INTERNAL_AND_GCLB" : "ALLOW_ALL")),
            attr("all_traffic_on_latest_revision", bool(true)),
            ...(env.length ? [attr("environment_variables", obj(env))] : []),
            ...(joinsNetwork(t, n)
              ? [
                  attr("direct_vpc_egress", str("VPC_EGRESS_PRIVATE_RANGES_ONLY")),
                  block("direct_vpc_network_interface", [], [attr("network", str(DEFAULT_NETWORK)), attr("subnetwork", str(DEFAULT_NETWORK))]),
                ]
              : []),
          ]),
        ],
        [BUILD_READY],
      ),
    ];
  }

  outputs(n: NamedNode): Output[] {
    return [{ suffix: "url", value: serviceUrl(n), description: `URL of ${n.label}` }];
  }

  override needs(_n: NamedNode): readonly GoogleNeed[] {
    return ["archive", "codeDir", "googleBuild"];
  }

  override grant(to: NamedNode): GoogleAccessGrant {
    return { roles: [invokerRole(to)], env: [[`${to.envPrefix}_URL`, serviceUrl(to)]], summary: "roles/run.invoker + URL env var" };
  }

  override serviceAccount(): boolean {
    return true;
  }

  apis(): readonly string[] {
    return ["cloudfunctions", "run", ...BUILD_APIS];
  }
}

export const cloudFunctionsTerraform = new CloudFunctionsTerraform();
