import type { FormSpec } from "./spec-form";

export const bedrockSpec: FormSpec = {
  sections: [
    {
      title: "Modelo",
      fields: [{ type: "text", key: "modelId", label: "Id del modelo", mono: true }],
    },
  ],
};
