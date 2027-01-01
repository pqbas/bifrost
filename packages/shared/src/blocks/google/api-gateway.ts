import { checkName, choice, compact, lowerHyphenName, overridesOf, text } from "../fields.js";
import { derivedGoogleName } from "./names.js";
import { defineGoogleBlock } from "./contract.js";
import type { Settings } from "../kind.js";

export const GCP_API_GATEWAY_LOCATIONS = [
  "us-central1",
  "us-east1",
  "us-east4",
  "us-west2",
  "europe-west1",
  "europe-west2",
  "asia-northeast1",
  "australia-southeast1",
] as const;
export type GcpApiGatewayLocation = (typeof GCP_API_GATEWAY_LOCATIONS)[number];

export interface GcpApiGatewayProperties {
  kind: "gcpApiGateway";
  gatewayName?: string;
  location?: GcpApiGatewayLocation;
}

export type GcpApiGatewaySettings = Settings<GcpApiGatewayProperties, "gatewayName">;

const NAME_MAX = 49;
const defaults = { location: "us-central1" } as const satisfies Omit<GcpApiGatewaySettings, "gatewayName">;

export const gcpApiGatewaySettings = (p?: GcpApiGatewayProperties): GcpApiGatewaySettings => ({ ...defaults, ...overridesOf(p) });

export const gcpApiGatewayBlock = defineGoogleBlock<GcpApiGatewayProperties, GcpApiGatewaySettings>()({
  kind: "gcpApiGateway",
  provider: "gcp",
  spec: {
    label: "API Gateway",
    tech: "OpenAPI gateway",
    terraformType: "google_api_gateway_gateway",
    description: "Public HTTP entry described with OpenAPI. Anyone with its URL can call it, and only it can call the services behind it.",
    category: "entry",
  },
  defaults,
  settings: gcpApiGatewaySettings,
  nameField: "gatewayName",
  derivedName: { max: NAME_MAX },
  fields: {
    gatewayName: derivedGoogleName("the gateway"),
    location: { type: "enum", hint: "Region of the gateway. API Gateway is only available in these.", values: GCP_API_GATEWAY_LOCATIONS, default: defaults.location },
  },
  parse: (i) => compact<GcpApiGatewayProperties>({ kind: "gcpApiGateway", gatewayName: text(i, "gatewayName"), location: choice(i, "location", GCP_API_GATEWAY_LOCATIONS) }),
  validate: (p, errors) => {
    checkName(errors, "gatewayName", p.gatewayName, lowerHyphenName(NAME_MAX));
    if (p.location !== undefined && !GCP_API_GATEWAY_LOCATIONS.includes(p.location)) errors.location = "API Gateway is not available in this region.";
  },
  handoff: "config",
  wiring: { targets: { cloudRun: "gatewayBackend", cloudFunctions: "gatewayBackend" } },
});
