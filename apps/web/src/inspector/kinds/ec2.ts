import { EC2_INSTANCE_TYPES } from "@bifrost/shared";
import { plain, portField, type FormSpec } from "./spec-form";

export const ec2Spec: FormSpec = {
  sections: [
    {
      title: "Instancia",
      fields: [
        { type: "name", key: "instanceName", label: "Nombre (tag Name)" },
        [{ type: "select", key: "instanceType", label: "Tipo", options: plain(EC2_INSTANCE_TYPES) }, portField("appPort", "Puerto de la app")],
        { type: "switch", key: "openToInternet", label: "Abrir el puerto a internet" },
      ],
    },
  ],
};
