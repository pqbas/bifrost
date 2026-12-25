import type { ServerBlock } from "../../model.js";
import { textractHandoff } from "./handoff.js";
import { textractTerraform } from "./terraform.js";

export const textractServer: ServerBlock = { kind: "textract", terraform: textractTerraform, handoff: textractHandoff };
