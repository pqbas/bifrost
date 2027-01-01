import type { GoogleServerBlock } from "#server/blocks/model.js";
import { vertexAiHandoff } from "./handoff.js";
import { vertexAiTerraform } from "./terraform.js";

export const vertexAiServer: GoogleServerBlock<"vertexAi"> = { kind: "vertexAi", terraform: vertexAiTerraform, handoff: vertexAiHandoff };
