import type { AwsServerBlock } from "#server/blocks/model.js";
import { redisHandoff } from "./handoff.js";
import { redisTerraform } from "./terraform.js";

export const redisServer: AwsServerBlock<"redis"> = { kind: "redis", terraform: redisTerraform, handoff: redisHandoff };
