import { cloudRunCpuMemory } from "@bifrost/shared";
import { attr, block, bool, num, obj, str, type Item } from "#server/features/terraform/domain/hcl.js";
import { BUILD_APIS, builtImage, imageBuild, imageBuildAddress, sourceArchive } from "#server/features/terraform/domain/google/build.js";
import { behindBalancer, DEFAULT_NETWORK, googleEnvironment, invokerRole, joinsNetwork, serviceUrl } from "#server/features/terraform/domain/google/compute.js";
import { serviceAccount } from "#server/features/terraform/domain/google/iam.js";
import { GCP_REGION } from "#server/features/terraform/domain/google/names.js";
import { accountEmail, googleResource } from "#server/features/terraform/domain/google/resources.js";
import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { settings } from "#server/features/terraform/domain/topology.js";
import { GoogleBlockTerraform, type GoogleAccessGrant, type GoogleNeed } from "../contract.js";
import type { Output } from "#server/blocks/contract/terraform.js";

class CloudRunTerraform extends GoogleBlockTerraform {
  resources(t: Topology, n: NamedNode): Item[] {
    const s = settings.cloudRun(n);
    const { cpu, memoryMb } = cloudRunCpuMemory(s.size);
    const built = this.isBuilt(n);
    return [
      serviceAccount(t, n),
      ...(built ? [...sourceArchive(t, n), imageBuild(n)] : []),
      googleResource(
        "google_cloud_run_v2_service",
        n.tfName,
        [
          attr("name", str(n.resourceName)),
          attr("location", GCP_REGION),
          attr("deletion_protection", bool(false)),
          attr("ingress", str(behindBalancer(t, n) ? "INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER" : "INGRESS_TRAFFIC_ALL")),
          block("template", [], [
            attr("service_account", accountEmail(n)),
            block("scaling", [], [attr("min_instance_count", num(s.minInstances)), attr("max_instance_count", num(s.maxInstances))]),
            block("containers", [], [
              attr("image", s.image === undefined ? builtImage(n) : str(s.image.replace(/\$\{/g, () => "$${").replace(/%\{/g, () => "%%{"))),
              block("ports", [], [attr("container_port", num(s.containerPort))]),
              block("resources", [], [attr("limits", obj([["cpu", str(String(cpu))], ["memory", str(`${memoryMb}Mi`)]]))]),
              ...googleEnvironment(t, n, s.environment).map(([name, value]) => block("env", [], [attr("name", str(name)), attr("value", value)])),
            ]),
            ...(joinsNetwork(t, n)
              ? [
                  block("vpc_access", [], [
                    attr("egress", str("PRIVATE_RANGES_ONLY")),
                    block("network_interfaces", [], [attr("network", str(DEFAULT_NETWORK)), attr("subnetwork", str(DEFAULT_NETWORK))]),
                  ]),
                ]
              : []),
          ]),
        ],
        built ? [imageBuildAddress(n)] : [],
      ),
    ];
  }

  outputs(n: NamedNode): Output[] {
    return [{ suffix: "url", value: serviceUrl(n), description: `URL of ${n.label}` }];
  }

  override needs(n: NamedNode): readonly GoogleNeed[] {
    return (this.isBuilt(n) ? ["archive", "codeDir", "googleBuild"] : []);
  }

  override grant(to: NamedNode): GoogleAccessGrant {
    return { roles: [invokerRole(to)], env: [[`${to.envPrefix}_URL`, serviceUrl(to)]], summary: "roles/run.invoker + URL env var" };
  }

  override serviceAccount(): boolean {
    return true;
  }

  apis(_t: Topology, n: NamedNode): readonly string[] {
    return ["run", ...(this.isBuilt(n) ? BUILD_APIS : [])];
  }

  private isBuilt(n: NamedNode): boolean {
    return settings.cloudRun(n).image === undefined;
  }
}

export const cloudRunTerraform = new CloudRunTerraform();
