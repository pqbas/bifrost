import { checkName, compact, overridesOf, pattern, text } from "../fields.js";
import { defineAwsBlock } from "./contract.js";
import type { Settings } from "../kind.js";
import { receiverOnlyReason } from "./receivers.js";

export interface BedrockProperties {
  kind: "bedrock";
  modelId?: string;
}

export type BedrockSettings = Settings<BedrockProperties, never>;

const defaults = { modelId: "amazon.nova-micro-v1:0" } as const satisfies BedrockSettings;

export const bedrockSettings = (p?: BedrockProperties): BedrockSettings => ({ ...defaults, ...overridesOf(p) });

const CROSS_REGION_PROFILE = /^(us|eu|apac|us-gov|ca|jp|au|global)\./;

export function bedrockModelParts(modelId: string): { profile: boolean; foundationModel: string } {
  const match = CROSS_REGION_PROFILE.exec(modelId);
  return match ? { profile: true, foundationModel: modelId.slice(match[0].length) } : { profile: false, foundationModel: modelId };
}

const label = "Bedrock";

export const bedrockBlock = defineAwsBlock<BedrockProperties, BedrockSettings>()({
  kind: "bedrock",
  provider: "aws",
  spec: {
    label,
    tech: "model",
    terraformType: "",
    description: "Foundation model. An arrow from compute grants invoke on the chosen model.",
    category: "ai",
  },
  defaults,
  settings: bedrockSettings,
  fields: {
    modelId: { type: "string", hint: "Model or inference profile ID, for example amazon.nova-micro-v1:0.", default: defaults.modelId },
  },
  parse: (i) => compact<BedrockProperties>({ kind: "bedrock", modelId: text(i, "modelId") }),
  validate: (p, errors) => {
    checkName(errors, "modelId", p.modelId, pattern(/^[a-z0-9-]+(\.[a-z0-9-]+)+(-v\d+)?(:[A-Za-z0-9-]+)*$/, "An ID like amazon.nova-micro-v1:0 or us.anthropic.claude-haiku-4-5-20251001-v1:0."));
  },
  handoff: null,
  wiring: { targets: {}, sendReason: receiverOnlyReason(label) },
});
