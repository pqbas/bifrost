import { attr, block, bool, call, comment, list, obj, raw, str, type Item, type Value } from "#server/features/terraform/domain/hcl.js";
import { serviceUrl } from "#server/features/terraform/domain/google/compute.js";
import { serviceAccount } from "#server/features/terraform/domain/google/iam.js";
import { accountEmail, googleBetaResource } from "#server/features/terraform/domain/google/resources.js";
import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { outgoing, ref, settings, title } from "#server/features/terraform/domain/topology.js";
import { GoogleBlockTerraform, type GoogleTerraformConnections, type GoogleNeed } from "../contract.js";
import type { Output } from "#server/blocks/contract/terraform.js";

const METHODS = ["get", "head", "post", "put", "patch", "delete", "options"] as const;

/** First part of the path of each target. Empty when there is only one, which receives everything. */
export const gatewayPrefix = (t: Topology, gateway: NamedNode, target: NamedNode): string =>
  outgoing(t, gateway, "gatewayBackend").length > 1 ? `/${target.tfName.replace(/_/g, "-")}` : "";

class GcpApiGatewayTerraform extends GoogleBlockTerraform {
  override readonly connections: GoogleTerraformConnections = { gatewayBackend: { resources: () => [], summary: () => "routes to it, signed with the gateway's service account", shapes: (c) => [c.from] } };

  resources(t: Topology, n: NamedNode): Item[] {
    const name = n.resourceName;
    const api = googleBetaResource("google_api_gateway_api", n.tfName, [attr("api_id", str(name))]);
    if (!this.hasTargets(t, n)) return [serviceAccount(t, n), api];
    const document = `${n.tfName}__openapi`;
    return [
      serviceAccount(t, n),
      api,
      comment("Public entry: the document asks for no key or login. The services behind it only accept the gateway's service account."),
      block("locals", [], [attr(document, call("jsonencode", this.openApi(t, n)))]),
      googleBetaResource("google_api_gateway_api_config", n.tfName, [
        attr("api", ref("google_api_gateway_api", n, "api_id")),
        attr("api_config_id", str(`config-\${substr(sha256(local.${document}), 0, 12)}`)),
        block("openapi_documents", [], [block("document", [], [attr("path", str("openapi.json")), attr("contents", raw(`base64encode(local.${document})`))])]),
        block("gateway_config", [], [block("backend_config", [], [attr("google_service_account", accountEmail(n))])]),
        block("lifecycle", [], [attr("create_before_destroy", bool(true))]),
      ]),
      googleBetaResource("google_api_gateway_gateway", n.tfName, [
        attr("gateway_id", str(name)),
        attr("region", str(settings.gcpApiGateway(n).location)),
        attr("api_config", ref("google_api_gateway_api_config", n, "id")),
      ]),
    ];
  }

  outputs(n: NamedNode, t: Topology): Output[] {
    return this.hasTargets(t, n) ? [{ suffix: "url", value: str(`https://\${google_api_gateway_gateway.${n.tfName}.default_hostname}`), description: `Public URL of ${n.label}` }] : [];
  }

  override warnings(t: Topology, n: NamedNode): string[] {
    return (this.hasTargets(t, n) ? [] : [`${title(n)}: connect it to Cloud Run or Cloud Functions so it can receive traffic.`]);
  }

  override needs(_n: NamedNode): readonly GoogleNeed[] {
    return ["googleBeta"];
  }

  override serviceAccount(): boolean {
    return true;
  }

  apis(): readonly string[] {
    return ["apigateway", "servicemanagement", "servicecontrol"];
  }

  private pathItem(target: NamedNode, scope: "root" | "all"): Value {
    const backend = obj([["address", serviceUrl(target)], ["jwt_audience", serviceUrl(target)], ["path_translation", str("APPEND_PATH_TO_ADDRESS")]]);
    return obj(
      METHODS.map((method): [string, Value] => [
        method,
        obj([
          ["operationId", str(`${target.tfName}_${scope}_${method}`)],
          ["x-google-backend", backend],
          ["responses", obj([["default", obj([["description", str("Answer of the service")]])]])],
        ]),
      ]),
    );
  }

  private openApi(t: Topology, n: NamedNode): Value {
    const paths = outgoing(t, n, "gatewayBackend").flatMap(({ to }): Array<[string, Value]> => {
      const prefix = gatewayPrefix(t, n, to);
      return [
        [prefix || "/", this.pathItem(to, "root")],
        [`${prefix}/**`, this.pathItem(to, "all")],
      ];
    });
    return obj([
      ["swagger", str("2.0")],
      ["info", obj([["title", str(n.resourceName)], ["version", str("1.0.0")]])],
      ["schemes", list([str("https")])],
      ["paths", obj(paths)],
    ]);
  }

  private hasTargets(t: Topology, n: NamedNode): boolean {
    return outgoing(t, n, "gatewayBackend").length > 0;
  }
}

export const gcpApiGatewayTerraform = new GcpApiGatewayTerraform();
