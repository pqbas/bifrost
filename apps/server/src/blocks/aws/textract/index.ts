import type { AwsServerBlock } from "#server/blocks/model.js";
import { textractHandoff } from "./handoff.js";
import { textractTerraform } from "./terraform.js";

export const textractServer: AwsServerBlock<"textract"> = { kind: "textract", terraform: textractTerraform, handoff: textractHandoff };
