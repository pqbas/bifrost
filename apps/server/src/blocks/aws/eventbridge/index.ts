import type { ServerBlock } from "../../model.js";
import { eventbridgeHandoff } from "./handoff.js";
import { eventbridgeTerraform } from "./terraform.js";

export const eventbridgeServer: ServerBlock = { kind: "eventbridge", terraform: eventbridgeTerraform, handoff: eventbridgeHandoff };
