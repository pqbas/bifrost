import type { AwsServerBlock } from "#server/blocks/model.js";
import { fargateHandoff } from "./handoff.js";
import { fargateTerraform } from "./terraform.js";

export const fargateServer: AwsServerBlock<"fargate"> = { kind: "fargate", terraform: fargateTerraform, handoff: fargateHandoff };
