import type { FormSpec } from "./spec-form";

export const eventbridgeSpec: FormSpec = {
  sections: [
    {
      title: "Bus and rule",
      fields: [
        { type: "name", key: "busName", label: "Bus name" },
        { type: "text", key: "eventSource", label: "Event source", mono: true },
      ],
    },
  ],
};
