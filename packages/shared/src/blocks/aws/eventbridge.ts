import { checkName, compact, derivedName, overridesOf, pattern, text } from "../fields.js";
import { defineBlock, type Settings } from "../kind.js";

export interface EventbridgeProperties {
  kind: "eventbridge";
  busName?: string;
  eventSource?: string;
}

export type EventbridgeSettings = Settings<EventbridgeProperties, "busName">;

const defaults = { eventSource: "bifrost.app" } as const satisfies Omit<EventbridgeSettings, "busName">;

export const eventbridgeSettings = (p?: EventbridgeProperties): EventbridgeSettings => ({ ...defaults, ...overridesOf(p) });

export const eventbridgeBlock = defineBlock<EventbridgeProperties, EventbridgeSettings>()({
  kind: "eventbridge",
  provider: "aws",
  spec: {
    label: "EventBridge",
    tech: "bus + rule",
    terraformType: "aws_cloudwatch_event_bus",
    description: "Event bus with a rule that routes matching events to targets.",
    category: "messaging",
  },
  defaults,
  settings: eventbridgeSettings,
  nameField: "busName",
  fields: {
    busName: derivedName("el bus"),
    eventSource: { type: "string", hint: "Campo source de los eventos que la regla enruta.", default: defaults.eventSource },
  },
  parse: (i) => compact<EventbridgeProperties>({ kind: "eventbridge", busName: text(i, "busName"), eventSource: text(i, "eventSource") }),
  validate: (p, errors) => {
    checkName(errors, "busName", p.busName, (v) => {
      if (!/^[A-Za-z0-9._-]{1,256}$/.test(v)) return "Hasta 256 caracteres, letras, números, puntos, guiones y guiones bajos.";
      return v === "default" ? "El bus default ya existe en la cuenta." : null;
    });
    checkName(errors, "eventSource", p.eventSource, pattern(/^[A-Za-z0-9._\/-]{1,256}$/, "Letras, números, puntos, guiones y barras, sin espacios."));
  },
  handoff: "config",
  wiring: {
    targets: { lambda: "eventTarget", sqs: "eventTarget", stepFunctions: "eventTarget" },
    accessTarget: true,
    sendReason: "EventBridge solo enruta eventos a una Lambda, una cola SQS o Step Functions.",
  },
});
