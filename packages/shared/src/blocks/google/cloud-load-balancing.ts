import { checkName, compact, lowerHyphenName, overridesOf, text } from "../fields.js";
import { derivedGoogleName } from "./names.js";
import { defineGoogleBlock } from "./contract.js";
import type { Settings } from "../kind.js";

export interface CloudLoadBalancingProperties {
  kind: "cloudLoadBalancing";
  loadBalancerName?: string;
  domain?: string;
}

export type CloudLoadBalancingSettings = Settings<CloudLoadBalancingProperties, "loadBalancerName" | "domain">;

const NAME_MAX = 40;
const DOMAIN_MAX = 253;
const DOMAIN = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$/;

export const cloudLoadBalancingSettings = (p?: CloudLoadBalancingProperties): CloudLoadBalancingSettings => ({ ...overridesOf(p) });

export const cloudLoadBalancingBlock = defineGoogleBlock<CloudLoadBalancingProperties, CloudLoadBalancingSettings>()({
  kind: "cloudLoadBalancing",
  provider: "gcp",
  spec: {
    label: "Cloud Load Balancing",
    tech: "HTTPS load balancer",
    terraformType: "google_compute_global_forwarding_rule",
    description: "Global HTTPS load balancer with a certificate that Google manages for your domain.",
    category: "entry",
  },
  settings: cloudLoadBalancingSettings,
  nameField: "loadBalancerName",
  derivedName: { max: NAME_MAX },
  fields: {
    loadBalancerName: derivedGoogleName("the load balancer"),
    domain: { type: "string", hint: "Domain that points to the balancer, for example api.example.com. Google issues the HTTPS certificate for it, so deploying needs one." },
  },
  parse: (i) => compact<CloudLoadBalancingProperties>({ kind: "cloudLoadBalancing", loadBalancerName: text(i, "loadBalancerName"), domain: text(i, "domain") }),
  validate: (p, errors) => {
    checkName(errors, "loadBalancerName", p.loadBalancerName, lowerHyphenName(NAME_MAX));
    checkName(errors, "domain", p.domain, (v) =>
      v.length <= DOMAIN_MAX && DOMAIN.test(v) ? null : "Use a lowercase domain like api.example.com, with no https://, port, path or wildcard.",
    );
  },
  handoff: null,
  wiring: { targets: { cloudRun: "balancerBackend", cloudFunctions: "balancerBackend" } },
});
