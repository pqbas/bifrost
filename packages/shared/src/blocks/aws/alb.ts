import { PORT_LIMITS } from "../common.js";
import { checkInt, checkName, compact, number, overridesOf, pattern, text } from "../fields.js";
import { derivedName } from "./fields.js";
import { defineAwsBlock } from "./contract.js";
import type { Settings } from "../kind.js";

export interface AlbProperties {
  kind: "alb";
  loadBalancerName?: string;
  listenerPort?: number;
  healthCheckPath?: string;
}

export type AlbSettings = Settings<AlbProperties, "loadBalancerName">;

const defaults = { listenerPort: 80, healthCheckPath: "/" } as const satisfies Omit<AlbSettings, "loadBalancerName">;

export const albSettings = (p?: AlbProperties): AlbSettings => ({ ...defaults, ...overridesOf(p) });

export const albBlock = defineAwsBlock<AlbProperties, AlbSettings>()({
  kind: "alb",
  provider: "aws",
  spec: {
    label: "Load Balancer",
    tech: "ALB",
    terraformType: "aws_lb",
    description: "Application Load Balancer that spreads HTTP traffic across targets.",
    category: "entry",
  },
  defaults,
  settings: albSettings,
  nameField: "loadBalancerName",
  fields: {
    loadBalancerName: derivedName("the load balancer"),
    listenerPort: { type: "integer", hint: "HTTP port of the listener.", range: PORT_LIMITS, default: defaults.listenerPort },
    healthCheckPath: { type: "string", hint: "Health check path, starting with /.", default: defaults.healthCheckPath },
  },
  parse: (i) =>
    compact<AlbProperties>({
      kind: "alb",
      loadBalancerName: text(i, "loadBalancerName"),
      listenerPort: number(i, "listenerPort"),
      healthCheckPath: text(i, "healthCheckPath"),
    }),
  validate: (p, errors) => {
    checkName(errors, "loadBalancerName", p.loadBalancerName, (v) =>
      /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,30}[A-Za-z0-9])?$/.test(v) && !v.startsWith("internal-")
        ? null
        : "Up to 32 characters: letters, numbers and hyphens, with no hyphen at the start or end.",
    );
    checkInt(errors, "listenerPort", p.listenerPort, PORT_LIMITS);
    checkName(errors, "healthCheckPath", p.healthCheckPath, pattern(/^\/[\x21-\x7e]{0,1023}$/, "Starts with / and has no spaces."));
  },
  handoff: null,
  wiring: {
    targets: { lambda: "albTarget", ec2: "albTarget", fargate: "albTarget" },
    receiveReason: "A Load Balancer only receives traffic from clients or an API Gateway.",
    sendReason: "A Load Balancer only sends traffic to EC2, Fargate or Lambda.",
  },
});
