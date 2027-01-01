import { name } from "../spec-form";
import { googleSpecInspector } from "./contract";

export const cloudLoadBalancingInspector = googleSpecInspector("cloudLoadBalancing", {
  sections: [{ title: "Load Balancer", fields: [name("loadBalancerName", "Name"), { type: "text", key: "domain", label: "Domain", mono: true }] }],
});
