import type { AwsServerBlock } from "#server/blocks/model.js";
import { apiGatewayHandoff } from "./handoff.js";
import { apiGatewayTerraform } from "./terraform.js";

export const apiGatewayServer: AwsServerBlock<"apiGateway"> = { kind: "apiGateway", terraform: apiGatewayTerraform, handoff: apiGatewayHandoff };
