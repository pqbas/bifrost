import { STEP_FUNCTIONS_TYPES } from "@bifrost/shared";
import type { FormSpec } from "./spec-form";

export const stepFunctionsSpec: FormSpec = {
  sections: [
    {
      title: "Máquina de estados",
      fields: [
        { type: "name", key: "stateMachineName", label: "Nombre" },
        {
          type: "segmented",
          key: "workflowType",
          label: "Tipo",
          options: STEP_FUNCTIONS_TYPES.map((value) => ({ value, label: value === "STANDARD" ? "Estándar" : "Exprés" })),
        },
      ],
      note: "Llama en orden a las Lambdas conectadas. Sin flechas, es un paso de prueba.",
    },
  ],
};
