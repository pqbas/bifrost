import { attr, bool, str, type Item } from "#server/features/terraform/domain/hcl.js";
import type { Connection, NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { lambdaPermission } from "#server/features/terraform/domain/aws/iam.js";
import { albUrl } from "../alb/terraform.js";
import { interp, outgoing, ref, resource, settings } from "#server/features/terraform/domain/topology.js";
import { AwsBlockTerraform, type AwsTerraformConnections } from "../contract.js";
import type { Output } from "#server/blocks/contract/terraform.js";

export const HTTP_API_INTEGRATION_TIMEOUT_SECONDS = 30;

function apiRoutes(t: Topology, api: NamedNode): Connection[] {
  return outgoing(t, api).filter((c) => c.kind === "apiRoute" || c.kind === "apiToAlb");
}

const proxied = (t: Topology, c: Connection): boolean => apiRoutes(t, c.from).length > 1;
export const routeKey = (t: Topology, c: Connection): string => (proxied(t, c) ? `ANY /${c.to.tfName.replace(/_/g, "-")}/{proxy+}` : "$default");

class ApiGatewayTerraform extends AwsBlockTerraform {
  override readonly connections: AwsTerraformConnections = {
    apiRoute: {
      resources: (t, c) => [
        ...this.apiRoute(t, c, [
          attr("integration_type", str("AWS_PROXY")),
          attr("integration_uri", ref("aws_lambda_function", c.to, "invoke_arn")),
          attr("payload_format_version", str("2.0")),
        ]),
        lambdaPermission(c, "apigateway.amazonaws.com", str(`${interp("aws_apigatewayv2_api", c.from, "execution_arn")}/*/*`)),
      ],
      summary: () => "route + Lambda integration + invoke permission",
      shapes: () => [],
    },
    apiToAlb: {
      resources: (t, c) =>
        this.apiRoute(t, c, [
          attr("integration_type", str("HTTP_PROXY")),
          attr("integration_method", str("ANY")),
          attr("integration_uri", str(proxied(t, c) ? `${albUrl(c.to)}/{proxy}` : albUrl(c.to))),
        ]),
      summary: () => "route + HTTP proxy integration to the load balancer",
      shapes: () => [],
    },
  };

  resources(_t: Topology, api: NamedNode): Item[] {
    return [
      resource("aws_apigatewayv2_api", api, [attr("name", str(api.resourceName)), attr("protocol_type", str("HTTP"))]),
      resource("aws_apigatewayv2_stage", api, [
        attr("api_id", ref("aws_apigatewayv2_api", api, "id")),
        attr("name", str(settings.apiGateway(api).stageName)),
        attr("auto_deploy", bool(true)),
      ]),
    ];
  }

  outputs(n: NamedNode): Output[] {
    return [{ suffix: "url", value: ref("aws_apigatewayv2_stage", n, "invoke_url"), description: `Invoke URL of ${n.label}` }];
  }

  private apiRoute(t: Topology, c: Connection, integration: Item[]): Item[] {
    return [
      resource("aws_apigatewayv2_integration", c, [attr("api_id", ref("aws_apigatewayv2_api", c.from, "id")), ...integration]),
      resource("aws_apigatewayv2_route", c, [
        attr("api_id", ref("aws_apigatewayv2_api", c.from, "id")),
        attr("route_key", str(routeKey(t, c))),
        attr("target", str(`integrations/\${aws_apigatewayv2_integration.${c.tfName}.id}`)),
      ]),
    ];
  }
}

export const apiGatewayTerraform = new ApiGatewayTerraform();
