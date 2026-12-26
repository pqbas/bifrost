import { STEP_FUNCTIONS_TYPES } from "@bifrost/shared";
import type { FormSpec } from "./spec-form";

export const stepFunctionsSpec: FormSpec = {
  sections: [
    {
      title: "State machine",
      fields: [
        { type: "name", key: "stateMachineName", label: "Name" },
        {
          type: "segmented",
          key: "workflowType",
          label: "Type",
          options: STEP_FUNCTIONS_TYPES.map((value) => ({ value, label: value === "STANDARD" ? "Standard" : "Express" })),
        },
      ],
    },
  ],
};
