import { checkName, compact, overridesOf, pattern, text } from "../fields.js";
import { derivedName } from "./fields.js";
import { defineAwsBlock } from "./contract.js";
import type { Settings } from "../kind.js";

export interface SnsProperties {
  kind: "sns";
  topicName?: string;
}

export type SnsSettings = Settings<SnsProperties, "topicName">;

const defaults = {} as const satisfies Omit<SnsSettings, "topicName">;

export const snsSettings = (p?: SnsProperties): SnsSettings => ({ ...defaults, ...overridesOf(p) });

export const snsBlock = defineAwsBlock<SnsProperties, SnsSettings>()({
  kind: "sns",
  provider: "aws",
  spec: {
    label: "SNS",
    tech: "topic",
    terraformType: "aws_sns_topic",
    description: "Pub/sub topic that fans messages out to subscribers.",
    category: "messaging",
  },
  defaults,
  settings: snsSettings,
  nameField: "topicName",
  fields: { topicName: derivedName("the topic") },
  parse: (i) => compact<SnsProperties>({ kind: "sns", topicName: text(i, "topicName") }),
  validate: (p, errors) => {
    checkName(errors, "topicName", p.topicName, pattern(/^[A-Za-z0-9_-]{1,256}$/, "Up to 256 characters: letters, numbers, hyphens and underscores."));
  },
  handoff: "config",
  wiring: {
    targets: { sqs: "snsSubscription", lambda: "snsSubscription" },
    sendReason: "SNS only delivers messages to an SQS queue or a Lambda.",
  },
});
