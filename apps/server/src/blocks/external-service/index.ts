import type { ServerBlock } from "../model.js";
import { externalServiceHandoff } from "./handoff.js";
import { externalServiceTerraform } from "./terraform.js";

export const externalServiceServer: ServerBlock<"externalService"> = { kind: "externalService", terraform: externalServiceTerraform, handoff: externalServiceHandoff };
