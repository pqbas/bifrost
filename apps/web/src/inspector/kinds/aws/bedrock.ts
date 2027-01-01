import { awsSpecInspector } from "./contract";

export const bedrockInspector = awsSpecInspector("bedrock", {
  sections: [
    {
      title: "Model",
      fields: [{ type: "text", key: "modelId", label: "Model ID", mono: true }],
    },
  ],
});
