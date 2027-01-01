import { outgoing, settings } from "../../../features/terraform/domain/topology.js";
import { bullet, code, title, type DocInput } from "../../../features/handoff/domain/doc-kit.js";
import { configDoc } from "../docs.js";
import { gatewayPrefix } from "./terraform.js";
import type { NamedNode, Topology } from "../../../features/terraform/domain/model.js";
import { GoogleBlockHandoff, type GoogleHandoffConnections } from "../contract.js";

class GcpApiGatewayHandoff extends GoogleBlockHandoff {
  override readonly buildRank = 1;

  override readonly connections: GoogleHandoffConnections = { gatewayBackend: { effect: (c) => `${title(c.from)} sends its requests to ${title(c.to)}.`, trigger: () => "gateway" } };

  doc(input: DocInput): string {
    const { t, n } = input;
    return configDoc(input, {
      what: "Public HTTP entry. Anyone with its URL can call it, with no key or login.",
      facts: [
        bullet("Gateway location", code(settings.gcpApiGateway(n).location)),
        ...outgoing(t, n, "gatewayBackend").map((c) => bullet("Route", `${code(`${gatewayPrefix(t, n, c.to)}/**`)} goes to ${title(c.to)}`)),
      ],
      idle: "It has no services behind it yet, so no gateway is created.",
      notes: ["The services behind it stay private and only accept the gateway's service account.", "The path reaches the service whole, including the first part that chooses it."],
      decisions: ["Decide how each request proves who it is, because the gateway doesn't check it", "Define the routes, request and answer formats of the API", "Set limits against abuse"],
    });
  }

  summary(t: Topology, n: NamedNode): string {
    return `Sends requests to ${outgoing(t, n, "gatewayBackend").length} service(s).`;
  }
}

export const gcpApiGatewayHandoff = new GcpApiGatewayHandoff();
