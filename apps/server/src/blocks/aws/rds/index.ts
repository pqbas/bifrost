import type { ServerBlock } from "../../model.js";
import { rdsHandoff } from "./handoff.js";
import { rdsTerraform } from "./terraform.js";

export const rdsServer: ServerBlock = { kind: "rds", terraform: rdsTerraform, handoff: rdsHandoff };
