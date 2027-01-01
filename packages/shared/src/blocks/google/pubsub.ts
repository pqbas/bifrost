import { checkInt, checkName, compact, number, overridesOf, text } from "../fields.js";
import { derivedGoogleName } from "./names.js";
import { defineGoogleBlock } from "./contract.js";
import type { Settings } from "../kind.js";
import { topicNameLimits } from "./names.js";

export interface PubsubProperties {
  kind: "pubsub";
  topicName?: string;
  ackDeadlineSeconds?: number;
}

export type PubsubSettings = Settings<PubsubProperties, "topicName">;

export const PUBSUB_ACK_LIMITS = [10, 600] as const;

const defaults = { ackDeadlineSeconds: 60 } as const satisfies Omit<PubsubSettings, "topicName">;

export const pubsubSettings = (p?: PubsubProperties): PubsubSettings => ({ ...defaults, ...overridesOf(p) });

function topicNameProblem(name: string): string | null {
  if (!/^[A-Za-z][A-Za-z0-9_-]{2,254}$/.test(name)) return "3 to 255 letters, numbers, hyphens or underscores, starting with a letter.";
  return name.startsWith("goog") ? "It can't start with goog." : null;
}

export const pubsubBlock = defineGoogleBlock<PubsubProperties, PubsubSettings>()({
  kind: "pubsub",
  provider: "gcp",
  spec: {
    label: "Pub/Sub",
    tech: "topic",
    terraformType: "google_pubsub_topic",
    description: "Message topic that delivers each message to every service connected to it.",
    category: "messaging",
  },
  defaults,
  settings: pubsubSettings,
  nameField: "topicName",
  derivedName: topicNameLimits,
  fields: {
    topicName: derivedGoogleName("the topic"),
    ackDeadlineSeconds: { type: "integer", hint: "Seconds a service has to answer before the message is sent again.", range: PUBSUB_ACK_LIMITS, default: defaults.ackDeadlineSeconds },
  },
  parse: (i) => compact<PubsubProperties>({ kind: "pubsub", topicName: text(i, "topicName"), ackDeadlineSeconds: number(i, "ackDeadlineSeconds") }),
  validate: (p, errors) => {
    checkName(errors, "topicName", p.topicName, topicNameProblem);
    checkInt(errors, "ackDeadlineSeconds", p.ackDeadlineSeconds, PUBSUB_ACK_LIMITS);
  },
  handoff: "config",
  wiring: { targets: { cloudRun: "pubsubPush", cloudFunctions: "pubsubPush", eventarc: "eventarcSource" } },
});
