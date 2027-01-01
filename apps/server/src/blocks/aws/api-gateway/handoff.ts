import type { Topology, NamedNode } from "../../../features/terraform/domain/model.js";
import { settings } from "../../../features/terraform/domain/topology.js";
import { SAMPLE_ACCOUNT } from "../../../features/handoff/domain/aws/context.js";
import type { Place, TriggerFact } from "../../../features/handoff/domain/context.js";
import { title, type DocInput } from "../../../features/handoff/domain/doc-kit.js";
import { SAMPLE_EPOCH_MS, sampleMessage } from "../../../features/handoff/domain/events.js";
import { routeKey } from "./terraform.js";
import { AwsBlockHandoff, type AwsHandoffConnections } from "../contract.js";

class ApiGatewayHandoff extends AwsBlockHandoff {
  override readonly connections: AwsHandoffConnections = {
    apiRoute: { effect: (c) => `${title(c.from)} routes requests to ${title(c.to)}.`, trigger: () => "http" },
    apiToAlb: { effect: (c) => `${title(c.from)} forwards requests to ${title(c.to)}.`, trigger: () => null },
  };

  doc(_input: DocInput): null {
    return null;
  }

  summary(_t: Topology, _n: NamedNode): null {
    return null;
  }

  override sampleEvent(t: Topology, trigger: TriggerFact, place: Place): unknown {
    const key = routeKey(t, trigger.connection);
    const path = key === "$default" ? "/items" : `/${trigger.connection.to.tfName.replace(/_/g, "-")}/items`;
    return {
      version: "2.0",
      routeKey: key,
      rawPath: path,
      rawQueryString: "limit=10",
      headers: { "content-type": "application/json", host: `abc123.execute-api.${place.region}.amazonaws.com` },
      queryStringParameters: { limit: "10" },
      requestContext: {
        accountId: SAMPLE_ACCOUNT,
        apiId: "abc123",
        domainName: `abc123.execute-api.${place.region}.amazonaws.com`,
        http: { method: "POST", path, protocol: "HTTP/1.1", sourceIp: "203.0.113.10", userAgent: "curl/8.7.1" },
        requestId: "c6af9ac6-7b61-11e6-9a41-93e8deadbeef",
        routeKey: key,
        stage: settings.apiGateway(trigger.from).stageName,
        time: "15/Jan/2026:12:00:00 +0000",
        timeEpoch: Number(SAMPLE_EPOCH_MS),
      },
      body: JSON.stringify(sampleMessage()),
      isBase64Encoded: false,
    };
  }
}

export const apiGatewayHandoff = new ApiGatewayHandoff();
