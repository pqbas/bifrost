import type { AwsServerBlock } from "#server/blocks/model.js";
import { snsHandoff } from "./handoff.js";
import { snsTerraform } from "./terraform.js";

export const snsServer: AwsServerBlock<"sns"> = { kind: "sns", terraform: snsTerraform, handoff: snsHandoff };
