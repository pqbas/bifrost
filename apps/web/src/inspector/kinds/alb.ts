import { portField, type FormSpec } from "./spec-form";

export const albSpec: FormSpec = {
  sections: [
    {
      title: "Load Balancer",
      fields: [
        { type: "name", key: "loadBalancerName", label: "Name" },
        [portField("listenerPort", "HTTP port"), { type: "text", key: "healthCheckPath", label: "Health check", mono: true }],
      ],
    },
  ],
};
