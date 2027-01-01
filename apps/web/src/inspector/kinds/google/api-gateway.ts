import { GCP_API_GATEWAY_LOCATIONS } from "@bifrost/shared";
import { name, plain } from "../spec-form";
import { googleSpecInspector } from "./contract";

export const gcpApiGatewayInspector = googleSpecInspector("gcpApiGateway", {
  sections: [{ title: "Gateway", fields: [name("gatewayName", "Name"), { type: "select", key: "location", label: "Region", options: plain(GCP_API_GATEWAY_LOCATIONS) }] }],
});
