import { portField, type FormSpec } from "./spec-form";

export const albSpec: FormSpec = {
  sections: [
    {
      title: "Load Balancer",
      fields: [
        { type: "name", key: "loadBalancerName", label: "Nombre", hint: "Hasta 32 caracteres." },
        [portField("listenerPort", "Puerto HTTP"), { type: "text", key: "healthCheckPath", label: "Health check", mono: true }],
      ],
      note: "Público, en la VPC por defecto. El primer destino recibe todo el tráfico y los demás una ruta /nombre.",
    },
  ],
};
