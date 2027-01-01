import type { GoogleServerBlock } from "#server/blocks/model.js";
import { pubsubHandoff } from "./handoff.js";
import { pubsubTerraform } from "./terraform.js";

export const pubsubServer: GoogleServerBlock<"pubsub"> = { kind: "pubsub", terraform: pubsubTerraform, handoff: pubsubHandoff };
