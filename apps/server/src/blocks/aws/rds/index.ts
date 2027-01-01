import type { AwsServerBlock } from "../../model.js";
import { rdsHandoff } from "./handoff.js";
import { rdsTerraform } from "./terraform.js";

export const rdsServer: AwsServerBlock<"rds"> = { kind: "rds", terraform: rdsTerraform, handoff: rdsHandoff };
