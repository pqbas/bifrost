import { PORT_LIMITS } from "../common.js";
import { checkInt, checkName, compact, derivedName, number, overridesOf, pattern, text } from "../fields.js";
import { defineBlock, type Settings } from "../kind.js";

export interface AlbProperties {
  kind: "alb";
  loadBalancerName?: string;
  listenerPort?: number;
  healthCheckPath?: string;
}

export type AlbSettings = Settings<AlbProperties, "loadBalancerName">;

const defaults = { listenerPort: 80, healthCheckPath: "/" } as const satisfies Omit<AlbSettings, "loadBalancerName">;

export const albSettings = (p?: AlbProperties): AlbSettings => ({ ...defaults, ...overridesOf(p) });

export const albBlock = defineBlock<AlbProperties, AlbSettings>()({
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
    loadBalancerName: derivedName("el Load Balancer"),
    listenerPort: { type: "integer", hint: "Puerto HTTP del listener.", range: PORT_LIMITS, default: defaults.listenerPort },
    healthCheckPath: { type: "string", hint: "Ruta del health check, empieza con /.", default: defaults.healthCheckPath },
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
        : "Hasta 32 caracteres, letras, números y guiones, sin guion al inicio ni al final.",
    );
    checkInt(errors, "listenerPort", p.listenerPort, PORT_LIMITS);
    checkName(errors, "healthCheckPath", p.healthCheckPath, pattern(/^\/[\x21-\x7e]{0,1023}$/, "Empieza con / y no lleva espacios."));
  },
  handoff: null,
  wiring: {
    targets: { lambda: "albTarget", ec2: "albTarget", fargate: "albTarget" },
    receiveReason: "El Load Balancer solo recibe tráfico de clientes o de un API Gateway.",
    sendReason: "El Load Balancer solo envía tráfico a EC2, Fargate o Lambda.",
  },
});
