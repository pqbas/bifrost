import { STEP_FUNCTIONS_TYPES } from "@bifrost/shared";
import { awsSpecInspector } from "./contract";

export const stepFunctionsInspector = awsSpecInspector("stepFunctions", {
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
});
