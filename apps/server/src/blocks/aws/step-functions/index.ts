import type { AwsServerBlock } from "#server/blocks/model.js";
import { stepFunctionsHandoff } from "./handoff.js";
import { stepFunctionsTerraform } from "./terraform.js";

export const stepFunctionsServer: AwsServerBlock<"stepFunctions"> = { kind: "stepFunctions", terraform: stepFunctionsTerraform, handoff: stepFunctionsHandoff };
