import type { GoogleServerBlock } from "#server/blocks/model.js";
import { workflowsHandoff } from "./handoff.js";
import { workflowsTerraform } from "./terraform.js";

export const workflowsServer: GoogleServerBlock<"workflows"> = { kind: "workflows", terraform: workflowsTerraform, handoff: workflowsHandoff };
