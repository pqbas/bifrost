import type { AwsServerBlock } from "../../model.js";
import { albHandoff } from "./handoff.js";
import { albTerraform } from "./terraform.js";

export const albServer: AwsServerBlock<"alb"> = { kind: "alb", terraform: albTerraform, handoff: albHandoff };
