import type { AwsServerBlock } from "#server/blocks/model.js";
import { lambdaHandoff } from "./handoff.js";
import { lambdaTerraform } from "./terraform.js";

export const lambdaServer: AwsServerBlock<"lambda"> = { kind: "lambda", terraform: lambdaTerraform, handoff: lambdaHandoff };
