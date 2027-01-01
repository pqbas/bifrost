import type { GoogleServerBlock } from "#server/blocks/model.js";
import { cloudFunctionsHandoff } from "./handoff.js";
import { cloudFunctionsTerraform } from "./terraform.js";

export const cloudFunctionsServer: GoogleServerBlock<"cloudFunctions"> = { kind: "cloudFunctions", terraform: cloudFunctionsTerraform, handoff: cloudFunctionsHandoff };
