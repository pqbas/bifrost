import type { GoogleServerBlock } from "#server/blocks/model.js";
import { memorystoreHandoff } from "./handoff.js";
import { memorystoreTerraform } from "./terraform.js";

export const memorystoreServer: GoogleServerBlock<"memorystore"> = { kind: "memorystore", terraform: memorystoreTerraform, handoff: memorystoreHandoff };
