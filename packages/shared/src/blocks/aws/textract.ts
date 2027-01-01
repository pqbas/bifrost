import { defineAwsBlock } from "./contract.js";
import { receiverOnlyReason } from "./receivers.js";

export interface TextractProperties {
  kind: "textract";
}

const label = "Textract";

export const textractBlock = defineAwsBlock<TextractProperties, Record<string, never>>()({
  kind: "textract",
  provider: "aws",
  spec: {
    label,
    tech: "OCR",
    terraformType: "",
    description: "Document text extraction. An arrow from compute grants the permissions.",
    category: "ai",
  },
  settings: () => ({}),
  fields: {},
  parse: () => ({ kind: "textract" }),
  validate: () => {},
  handoff: null,
  wiring: { targets: {}, sendReason: receiverOnlyReason(label) },
});
