import type { GoogleServerBlock } from "#server/blocks/model.js";
import { cloudLoadBalancingHandoff } from "./handoff.js";
import { cloudLoadBalancingTerraform } from "./terraform.js";

export const cloudLoadBalancingServer: GoogleServerBlock<"cloudLoadBalancing"> = { kind: "cloudLoadBalancing", terraform: cloudLoadBalancingTerraform, handoff: cloudLoadBalancingHandoff };
