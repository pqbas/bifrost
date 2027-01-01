import type { AwsServerBlock } from "#server/blocks/model.js";
import { bedrockHandoff } from "./handoff.js";
import { bedrockTerraform } from "./terraform.js";

export const bedrockServer: AwsServerBlock<"bedrock"> = { kind: "bedrock", terraform: bedrockTerraform, handoff: bedrockHandoff };
