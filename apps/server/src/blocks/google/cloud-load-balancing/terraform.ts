import { shortHash } from "@bifrost/shared";
import { attr, block, bool, comment, list, raw, str, strList, type Item, type Value } from "#server/features/terraform/domain/hcl.js";
import { serviceName } from "#server/features/terraform/domain/google/compute.js";
import { GCP_REGION } from "#server/features/terraform/domain/google/names.js";
import { googleResource } from "#server/features/terraform/domain/google/resources.js";
import type { Connection, NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { outgoing, ref, settings, title } from "#server/features/terraform/domain/topology.js";
import { GoogleBlockTerraform, type GoogleTerraformConnections } from "../contract.js";
import type { Output } from "#server/blocks/contract/terraform.js";

const HTTPS_PORT = "443";

class CloudLoadBalancingTerraform extends GoogleBlockTerraform {
  override readonly connections: GoogleTerraformConnections = {
    balancerBackend: { resources: (_t, c) => this.backend(c), summary: () => "serverless backend. The balancer can't sign requests, so the service opens to anyone who comes through it", shapes: (c) => [c.from, c.to] },
  };

  resources(t: Topology, n: NamedNode): Item[] {
    const { domain } = settings.cloudLoadBalancing(n);
    const targets = outgoing(t, n, "balancerBackend");
    return [
      googleResource("google_compute_global_address", n.tfName, [attr("name", str(n.resourceName))]),
      ...this.urlMap(n, targets),
      ...(domain && targets.length ? this.httpsEntry(n, domain) : []),
    ];
  }

  outputs(n: NamedNode): Output[] {
    const { domain } = settings.cloudLoadBalancing(n);
    return [
      ...(domain ? [{ suffix: "url", value: str(`https://${domain}`), description: `URL of ${n.label}` }] : []),
      { suffix: "ip_address", value: raw(`google_compute_global_address.${n.tfName}.address`), description: `Address the DNS of ${n.label} must point to` },
    ];
  }

  override warnings(t: Topology, n: NamedNode): string[] {
    return (outgoing(t, n, "balancerBackend").length ? [] : [`${title(n)}: connect it to Cloud Run or Cloud Functions so it can receive traffic.`]);
  }

  override blockers(_t: Topology, n: NamedNode): string[] {
    return (settings.cloudLoadBalancing(n).domain ? [] : [`${title(n)}: add a domain. Google needs it to issue the HTTPS certificate.`]);
  }

  apis(): readonly string[] {
    return ["compute"];
  }

  private backendId(c: Connection): Value {
    return ref("google_compute_backend_service", c, "id");
  }

  private backend(c: Connection): Item[] {
    const name = `${c.from.resourceName}-${shortHash(c.to.tfName)}`;
    return [
      googleResource("google_compute_region_network_endpoint_group", c.tfName, [
        attr("name", str(name)),
        attr("region", GCP_REGION),
        attr("network_endpoint_type", str("SERVERLESS")),
        block("cloud_run", [], [attr("service", serviceName(c.to))]),
      ]),
      googleResource("google_compute_backend_service", c.tfName, [
        attr("name", str(name)),
        attr("protocol", str("HTTPS")),
        attr("load_balancing_scheme", str("EXTERNAL_MANAGED")),
        block("backend", [], [attr("group", ref("google_compute_region_network_endpoint_group", c, "id"))]),
      ]),
    ];
  }

  /** The oldest wire receives every path the others don't claim. */
  private urlMap(n: NamedNode, targets: readonly Connection[]): Item[] {
    const [oldest, ...others] = targets;
    if (!oldest) return [];
    const rules = others.map((c) => {
      const prefix = `/${c.to.tfName.replace(/_/g, "-")}`;
      return block("path_rule", [], [attr("paths", strList([prefix, `${prefix}/*`])), attr("service", this.backendId(c))]);
    });
    return [
      googleResource("google_compute_url_map", n.tfName, [
        attr("name", str(n.resourceName)),
        attr("default_service", this.backendId(oldest)),
        ...(rules.length
          ? [
              block("host_rule", [], [attr("hosts", strList(["*"])), attr("path_matcher", str("targets"))]),
              block("path_matcher", [], [attr("name", str("targets")), attr("default_service", this.backendId(oldest)), ...rules]),
            ]
          : []),
      ]),
    ];
  }

  private httpsEntry(n: NamedNode, domain: string): Item[] {
    return [
      comment(`Google issues the certificate once the DNS of ${domain} points to the address above.`),
      googleResource("google_compute_managed_ssl_certificate", n.tfName, [
        attr("name", str(`${n.resourceName}-${shortHash(domain)}`)),
        block("managed", [], [attr("domains", strList([domain]))]),
        block("lifecycle", [], [attr("create_before_destroy", bool(true))]),
      ]),
      googleResource("google_compute_target_https_proxy", n.tfName, [
        attr("name", str(n.resourceName)),
        attr("url_map", ref("google_compute_url_map", n, "id")),
        attr("ssl_certificates", list([ref("google_compute_managed_ssl_certificate", n, "id")])),
      ]),
      googleResource("google_compute_global_forwarding_rule", n.tfName, [
        attr("name", str(n.resourceName)),
        attr("load_balancing_scheme", str("EXTERNAL_MANAGED")),
        attr("ip_address", ref("google_compute_global_address", n, "id")),
        attr("port_range", str(HTTPS_PORT)),
        attr("target", ref("google_compute_target_https_proxy", n, "id")),
      ]),
    ];
  }
}

export const cloudLoadBalancingTerraform = new CloudLoadBalancingTerraform();
