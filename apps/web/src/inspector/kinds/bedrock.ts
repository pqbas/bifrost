import type { FormSpec } from "./spec-form";

export const bedrockSpec: FormSpec = {
  sections: [
    {
      title: "Model",
      fields: [{ type: "text", key: "modelId", label: "Model ID", mono: true }],
    },
  ],
};
