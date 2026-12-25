import type { ServerBlock } from "../../model.js";
import { fargateHandoff } from "./handoff.js";
import { fargateTerraform } from "./terraform.js";

export const fargateServer: ServerBlock = { kind: "fargate", terraform: fargateTerraform, handoff: fargateHandoff };
