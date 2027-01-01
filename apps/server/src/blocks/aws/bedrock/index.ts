import type { AwsServerBlock } from "../../model.js";
import { bedrockHandoff } from "./handoff.js";
import { bedrockTerraform } from "./terraform.js";

export const bedrockServer: AwsServerBlock<"bedrock"> = { kind: "bedrock", terraform: bedrockTerraform, handoff: bedrockHandoff };
