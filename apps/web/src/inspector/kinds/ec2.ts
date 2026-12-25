import { EC2_INSTANCE_TYPES } from "@bifrost/shared";
import { plain, portField, type FormSpec } from "./spec-form";

export const ec2Spec: FormSpec = {
  sections: [
    {
      title: "Instancia",
      fields: [
        { type: "name", key: "instanceName", label: "Nombre (tag Name)" },
        [{ type: "select", key: "instanceType", label: "Tipo", options: plain(EC2_INSTANCE_TYPES) }, portField("appPort", "Puerto de la app")],
        { type: "switch", key: "openToInternet", label: "Abrir el puerto a internet", hint: "Sin esto solo llega tráfico de un Load Balancer." },
      ],
      note: "Amazon Linux 2023 con un servidor web de prueba. Entra con Session Manager, sin llaves SSH.",
    },
  ],
};
