import type { GoogleServerBlock } from "../../model.js";
import { gcpApiGatewayHandoff } from "./handoff.js";
import { gcpApiGatewayTerraform } from "./terraform.js";

export const gcpApiGatewayServer: GoogleServerBlock<"gcpApiGateway"> = { kind: "gcpApiGateway", terraform: gcpApiGatewayTerraform, handoff: gcpApiGatewayHandoff };
