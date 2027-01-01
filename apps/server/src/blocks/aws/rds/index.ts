import type { AwsServerBlock } from "#server/blocks/model.js";
import { rdsHandoff } from "./handoff.js";
import { rdsTerraform } from "./terraform.js";

export const rdsServer: AwsServerBlock<"rds"> = { kind: "rds", terraform: rdsTerraform, handoff: rdsHandoff };
