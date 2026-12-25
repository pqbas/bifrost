import { attr, bool, str, type Item } from "../../../features/terraform/domain/hcl.js";
import type { Connection, NamedNode, Topology } from "../../../features/terraform/domain/model.js";
import { lambdaPermission } from "../../../features/terraform/domain/iam.js";
import { albUrl } from "../alb/terraform.js";
import { interp, outgoing, ref, resource, settings } from "../../../features/terraform/domain/topology.js";
import type { ConnectionTerraform, TerraformBehavior } from "../../model.js";

export const HTTP_API_INTEGRATION_TIMEOUT_SECONDS = 30;

function resources(_t: Topology, api: NamedNode): Item[] {
  return [
    resource("aws_apigatewayv2_api", api, [attr("name", str(api.awsName)), attr("protocol_type", str("HTTP"))]),
    resource("aws_apigatewayv2_stage", api, [
      attr("api_id", ref("aws_apigatewayv2_api", api, "id")),
      attr("name", str(settings.apiGateway(api).stageName)),
      attr("auto_deploy", bool(true)),
    ]),
  ];
}

function apiRoutes(t: Topology, api: NamedNode): Connection[] {
  return outgoing(t, api).filter((c) => c.kind === "apiRoute" || c.kind === "apiToAlb");
}

const proxied = (t: Topology, c: Connection): boolean => apiRoutes(t, c.from).length > 1;
export const routeKey = (t: Topology, c: Connection): string => (proxied(t, c) ? `ANY /${c.to.tfName.replace(/_/g, "-")}/{proxy+}` : "$default");

function apiRoute(t: Topology, c: Connection, integration: Item[]): Item[] {
  return [
    resource("aws_apigatewayv2_integration", c, [attr("api_id", ref("aws_apigatewayv2_api", c.from, "id")), ...integration]),
    resource("aws_apigatewayv2_route", c, [
      attr("api_id", ref("aws_apigatewayv2_api", c.from, "id")),
      attr("route_key", str(routeKey(t, c))),
      attr("target", str(`integrations/\${aws_apigatewayv2_integration.${c.tfName}.id}`)),
    ]),
  ];
}

const routeToLambda: ConnectionTerraform = {
  resources: (t, c) => [
    ...apiRoute(t, c, [
      attr("integration_type", str("AWS_PROXY")),
      attr("integration_uri", ref("aws_lambda_function", c.to, "invoke_arn")),
      attr("payload_format_version", str("2.0")),
    ]),
    lambdaPermission(c, "apigateway.amazonaws.com", str(`${interp("aws_apigatewayv2_api", c.from, "execution_arn")}/*/*`)),
  ],
  summary: () => "route + Lambda integration + invoke permission",
  shapes: () => [],
};

const routeToAlb: ConnectionTerraform = {
  resources: (t, c) =>
    apiRoute(t, c, [
      attr("integration_type", str("HTTP_PROXY")),
      attr("integration_method", str("ANY")),
      attr("integration_uri", str(proxied(t, c) ? `${albUrl(c.to)}/{proxy}` : albUrl(c.to))),
    ]),
  summary: () => "route + HTTP proxy integration to the load balancer",
  shapes: () => [],
};

export const apiGatewayTerraform: TerraformBehavior = {
  connections: { apiRoute: routeToLambda, apiToAlb: routeToAlb },
  resources,
  outputs: (n) => [{ suffix: "url", value: ref("aws_apigatewayv2_stage", n, "invoke_url"), description: `Invoke URL of ${n.label}` }],
};
