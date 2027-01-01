import type { AwsServerBlock } from "#server/blocks/model.js";
import { sqsHandoff } from "./handoff.js";
import { sqsTerraform } from "./terraform.js";

export const sqsServer: AwsServerBlock<"sqs"> = { kind: "sqs", terraform: sqsTerraform, handoff: sqsHandoff };
