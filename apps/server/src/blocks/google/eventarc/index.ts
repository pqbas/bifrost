import type { GoogleServerBlock } from "../../model.js";
import { eventarcHandoff } from "./handoff.js";
import { eventarcTerraform } from "./terraform.js";

export const eventarcServer: GoogleServerBlock<"eventarc"> = { kind: "eventarc", terraform: eventarcTerraform, handoff: eventarcHandoff };
