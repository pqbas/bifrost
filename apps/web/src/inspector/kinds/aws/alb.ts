import { portField } from "../spec-form";
import { awsSpecInspector } from "./contract";

export const albInspector = awsSpecInspector("alb", {
  sections: [
    {
      title: "Load Balancer",
      fields: [
        { type: "name", key: "loadBalancerName", label: "Name" },
        [portField("listenerPort", "HTTP port"), { type: "text", key: "healthCheckPath", label: "Health check", mono: true }],
      ],
    },
  ],
});
