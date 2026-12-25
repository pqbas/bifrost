import { checkName, compact, derivedName, overridesOf, pattern, text } from "../fields.js";
import { defineBlock, type Settings } from "../kind.js";

export interface SnsProperties {
  kind: "sns";
  topicName?: string;
}

export type SnsSettings = Settings<SnsProperties, "topicName">;

const defaults = {} as const satisfies Omit<SnsSettings, "topicName">;

export const snsSettings = (p?: SnsProperties): SnsSettings => ({ ...defaults, ...overridesOf(p) });

export const snsBlock = defineBlock<SnsProperties, SnsSettings>()({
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
  fields: { topicName: derivedName("el tema") },
  parse: (i) => compact<SnsProperties>({ kind: "sns", topicName: text(i, "topicName") }),
  validate: (p, errors) => {
    checkName(errors, "topicName", p.topicName, pattern(/^[A-Za-z0-9_-]{1,256}$/, "Hasta 256 caracteres, letras, números, guiones y guiones bajos."));
  },
  handoff: "config",
  wiring: {
    targets: { sqs: "snsSubscription", lambda: "snsSubscription" },
    accessTarget: true,
    sendReason: "SNS solo entrega mensajes a una cola SQS o a una Lambda.",
  },
});
