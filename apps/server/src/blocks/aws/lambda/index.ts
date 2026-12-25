import type { ServerBlock } from "../../model.js";
import { lambdaHandoff } from "./handoff.js";
import { lambdaTerraform } from "./terraform.js";

export const lambdaServer: ServerBlock = { kind: "lambda", terraform: lambdaTerraform, handoff: lambdaHandoff };
