import type { ServerBlock } from "../../model.js";
import { sqsHandoff } from "./handoff.js";
import { sqsTerraform } from "./terraform.js";

export const sqsServer: ServerBlock = { kind: "sqs", terraform: sqsTerraform, handoff: sqsHandoff };
