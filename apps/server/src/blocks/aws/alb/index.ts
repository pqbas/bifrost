import type { ServerBlock } from "../../model.js";
import { albHandoff } from "./handoff.js";
import { albTerraform } from "./terraform.js";

export const albServer: ServerBlock = { kind: "alb", terraform: albTerraform, handoff: albHandoff };
