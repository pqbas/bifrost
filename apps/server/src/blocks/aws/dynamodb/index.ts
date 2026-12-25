import type { ServerBlock } from "../../model.js";
import { dynamodbHandoff } from "./handoff.js";
import { dynamodbTerraform } from "./terraform.js";

export const dynamodbServer: ServerBlock = { kind: "dynamodb", terraform: dynamodbTerraform, handoff: dynamodbHandoff };
