import { checkName, compact, overridesOf, text } from "../fields.js";
import { derivedName } from "./fields.js";
import { defineAwsBlock } from "./contract.js";
import type { Settings } from "../kind.js";

export interface ApiGatewayProperties {
  kind: "apiGateway";
  apiName?: string;
  stageName?: string;
}

export type ApiGatewaySettings = Settings<ApiGatewayProperties, "apiName">;

const defaults = { stageName: "$default" } as const satisfies Omit<ApiGatewaySettings, "apiName">;

export function apiGatewaySettings(p?: ApiGatewayProperties): ApiGatewaySettings {
  return { ...defaults, ...overridesOf(p) };
}

export const apiGatewayBlock = defineAwsBlock<ApiGatewayProperties, ApiGatewaySettings>()({
  kind: "apiGateway",
  provider: "aws",
  spec: {
    label: "API Gateway",
    tech: "HTTP API",
    terraformType: "aws_apigatewayv2_api",
    description: "Entry point that receives client requests and routes them.",
    category: "entry",
  },
  defaults,
  settings: apiGatewaySettings,
  nameField: "apiName",
  fields: {
    apiName: derivedName("the API"),
    stageName: { type: "string", hint: "API stage: $default, or letters, numbers and hyphens.", default: defaults.stageName },
  },
  parse: (i) => compact<ApiGatewayProperties>({ kind: "apiGateway", apiName: text(i, "apiName"), stageName: text(i, "stageName") }),
  validate: (p, errors) => {
    checkName(errors, "apiName", p.apiName, (v) =>
      v.length <= 128 && /^[A-Za-z0-9 _.:/-]+$/.test(v) ? null : "Up to 128 characters: letters, numbers, spaces and . _ - : /",
    );
    checkName(errors, "stageName", p.stageName, (v) =>
      v === "$default" || /^[A-Za-z0-9_-]{1,128}$/.test(v) ? null : "Use $default, or letters, numbers, hyphens and underscores.",
    );
  },
  handoff: null,
  wiring: {
    targets: { lambda: "apiRoute", alb: "apiToAlb" },
    receiveReason: "API Gateway only receives requests from clients. Draw the arrow from the API Gateway to a Lambda or a Load Balancer.",
    sendReason: "API Gateway only integrates with a Lambda or a Load Balancer.",
  },
});
