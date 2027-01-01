import type { AwsServerBlock } from "#server/blocks/model.js";
import { eventbridgeHandoff } from "./handoff.js";
import { eventbridgeTerraform } from "./terraform.js";

export const eventbridgeServer: AwsServerBlock<"eventbridge"> = { kind: "eventbridge", terraform: eventbridgeTerraform, handoff: eventbridgeHandoff };
