import type { ServerBlock } from "../../model.js";
import { bedrockHandoff } from "./handoff.js";
import { bedrockTerraform } from "./terraform.js";

export const bedrockServer: ServerBlock = { kind: "bedrock", terraform: bedrockTerraform, handoff: bedrockHandoff };
