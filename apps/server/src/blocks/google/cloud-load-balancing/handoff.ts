import { title, type DocInput } from "../../../features/handoff/domain/doc-kit.js";
import type { NamedNode, Topology } from "../../../features/terraform/domain/model.js";
import { GoogleBlockHandoff, type GoogleHandoffConnections } from "../contract.js";

class CloudLoadBalancingHandoff extends GoogleBlockHandoff {
  override readonly connections: GoogleHandoffConnections = { balancerBackend: { effect: (c) => `${title(c.from)} sends its requests to ${title(c.to)}.`, trigger: () => "balancer" } };

  doc(_input: DocInput): null {
    return null;
  }

  summary(_t: Topology, _n: NamedNode): null {
    return null;
  }
}

export const cloudLoadBalancingHandoff = new CloudLoadBalancingHandoff();
