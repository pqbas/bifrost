import type { FormSpec } from "./spec-form";

export const bedrockSpec: FormSpec = {
  sections: [
    {
      title: "Modelo",
      fields: [{ type: "text", key: "modelId", label: "Id del modelo", mono: true, hint: "Un id base o un perfil como us.anthropic.claude-haiku-4-5-20251001-v1:0." }],
      note: "Bedrock no crea recursos. Una flecha desde una Lambda, EC2 o Fargate le da permiso de invocar este modelo. Actívalo antes en la consola de Bedrock si hace falta.",
    },
  ],
};
