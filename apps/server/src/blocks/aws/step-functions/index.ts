import type { ServerBlock } from "../../model.js";
import { stepFunctionsHandoff } from "./handoff.js";
import { stepFunctionsTerraform } from "./terraform.js";

export const stepFunctionsServer: ServerBlock = { kind: "stepFunctions", terraform: stepFunctionsTerraform, handoff: stepFunctionsHandoff };
