import { checkName, compact, derivedName, overridesOf, text } from "../fields.js";
import { defineBlock, type Settings } from "../kind.js";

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

export const apiGatewayBlock = defineBlock<ApiGatewayProperties, ApiGatewaySettings>()({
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
    apiName: derivedName("la API"),
    stageName: { type: "string", hint: "Etapa de la API, $default o letras, números y guiones.", default: defaults.stageName },
  },
  parse: (i) => compact<ApiGatewayProperties>({ kind: "apiGateway", apiName: text(i, "apiName"), stageName: text(i, "stageName") }),
  validate: (p, errors) => {
    checkName(errors, "apiName", p.apiName, (v) =>
      v.length <= 128 && /^[A-Za-z0-9 _.:/-]+$/.test(v) ? null : "Hasta 128 caracteres, letras, números, espacios y . _ - : /",
    );
    checkName(errors, "stageName", p.stageName, (v) =>
      v === "$default" || /^[A-Za-z0-9_-]{1,128}$/.test(v) ? null : "Usa $default o letras, números, guiones y guiones bajos.",
    );
  },
  handoff: null,
  wiring: {
    targets: { lambda: "apiRoute", alb: "apiToAlb" },
    receiveReason: "API Gateway solo recibe peticiones de clientes. Dibuja la flecha desde el API Gateway hacia una Lambda o un Load Balancer.",
    sendReason: "API Gateway solo se integra con una Lambda o un Load Balancer.",
  },
});
