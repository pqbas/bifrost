import type { ServerBlock } from "../../model.js";
import { snsHandoff } from "./handoff.js";
import { snsTerraform } from "./terraform.js";

export const snsServer: ServerBlock = { kind: "sns", terraform: snsTerraform, handoff: snsHandoff };
