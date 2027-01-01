import type { AwsServerBlock } from "#server/blocks/model.js";
import { dynamodbHandoff } from "./handoff.js";
import { dynamodbTerraform } from "./terraform.js";

export const dynamodbServer: AwsServerBlock<"dynamodb"> = { kind: "dynamodb", terraform: dynamodbTerraform, handoff: dynamodbHandoff };
