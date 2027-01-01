import type { GoogleServerBlock } from "#server/blocks/model.js";
import { gcpApiGatewayHandoff } from "./handoff.js";
import { gcpApiGatewayTerraform } from "./terraform.js";

export const gcpApiGatewayServer: GoogleServerBlock<"gcpApiGateway"> = { kind: "gcpApiGateway", terraform: gcpApiGatewayTerraform, handoff: gcpApiGatewayHandoff };
