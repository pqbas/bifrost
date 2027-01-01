import { googleSpecInspector } from "./contract";

export const vertexAiInspector = googleSpecInspector("vertexAi", {
  sections: [{ title: "Model", fields: [{ type: "text", key: "model", label: "Model", mono: true }, { type: "text", key: "location", label: "Location", mono: true }] }],
});
