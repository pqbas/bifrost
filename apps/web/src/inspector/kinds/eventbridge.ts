import type { FormSpec } from "./spec-form";

export const eventbridgeSpec: FormSpec = {
  sections: [
    {
      title: "Bus y regla",
      fields: [
        { type: "name", key: "busName", label: "Nombre del bus" },
        { type: "text", key: "eventSource", label: "Source que captura la regla", mono: true },
      ],
    },
  ],
};
