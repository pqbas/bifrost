import type { FormSpec } from "./spec-form";

export const eventbridgeSpec: FormSpec = {
  sections: [
    {
      title: "Bus y regla",
      fields: [
        { type: "name", key: "busName", label: "Nombre del bus" },
        { type: "text", key: "eventSource", label: "Source que captura la regla", mono: true },
      ],
      note: "La regla envía a los destinos conectados los eventos con ese source.",
    },
  ],
};
