import type { GoogleServerBlock } from "#server/blocks/model.js";
import { cloudRunHandoff } from "./handoff.js";
import { cloudRunTerraform } from "./terraform.js";

export const cloudRunServer: GoogleServerBlock<"cloudRun"> = { kind: "cloudRun", terraform: cloudRunTerraform, handoff: cloudRunHandoff };
