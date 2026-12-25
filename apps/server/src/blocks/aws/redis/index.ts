import type { ServerBlock } from "../../model.js";
import { redisHandoff } from "./handoff.js";
import { redisTerraform } from "./terraform.js";

export const redisServer: ServerBlock = { kind: "redis", terraform: redisTerraform, handoff: redisHandoff };
