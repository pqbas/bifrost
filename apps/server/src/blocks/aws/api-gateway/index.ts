import type { ServerBlock } from "../../model.js";
import { apiGatewayHandoff } from "./handoff.js";
import { apiGatewayTerraform } from "./terraform.js";

export const apiGatewayServer: ServerBlock = { kind: "apiGateway", terraform: apiGatewayTerraform, handoff: apiGatewayHandoff };
