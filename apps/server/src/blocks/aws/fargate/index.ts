import type { AwsServerBlock } from "../../model.js";
import { fargateHandoff } from "./handoff.js";
import { fargateTerraform } from "./terraform.js";

export const fargateServer: AwsServerBlock<"fargate"> = { kind: "fargate", terraform: fargateTerraform, handoff: fargateHandoff };
