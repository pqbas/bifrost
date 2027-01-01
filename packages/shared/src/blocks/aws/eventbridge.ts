import { checkName, compact, overridesOf, pattern, text } from "../fields.js";
import { derivedName } from "./fields.js";
import { defineAwsBlock } from "./contract.js";
import type { Settings } from "../kind.js";

export interface EventbridgeProperties {
  kind: "eventbridge";
  busName?: string;
  eventSource?: string;
}

export type EventbridgeSettings = Settings<EventbridgeProperties, "busName">;

const defaults = { eventSource: "bifrost.app" } as const satisfies Omit<EventbridgeSettings, "busName">;

export const eventbridgeSettings = (p?: EventbridgeProperties): EventbridgeSettings => ({ ...defaults, ...overridesOf(p) });

export const eventbridgeBlock = defineAwsBlock<EventbridgeProperties, EventbridgeSettings>()({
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
    busName: derivedName("the bus"),
    eventSource: { type: "string", hint: "Source field of the events the rule routes.", default: defaults.eventSource },
  },
  parse: (i) => compact<EventbridgeProperties>({ kind: "eventbridge", busName: text(i, "busName"), eventSource: text(i, "eventSource") }),
  validate: (p, errors) => {
    checkName(errors, "busName", p.busName, (v) => {
      if (!/^[A-Za-z0-9._-]{1,256}$/.test(v)) return "Up to 256 characters: letters, numbers, dots, hyphens and underscores.";
      return v === "default" ? "The default bus already exists in the account." : null;
    });
    checkName(errors, "eventSource", p.eventSource, pattern(/^[A-Za-z0-9._\/-]{1,256}$/, "Letters, numbers, dots, hyphens and slashes, with no spaces."));
  },
  handoff: "config",
  wiring: {
    targets: { lambda: "eventTarget", sqs: "eventTarget", stepFunctions: "eventTarget" },
    sendReason: "EventBridge only routes events to a Lambda, an SQS queue or Step Functions.",
  },
});
