import { EC2_INSTANCE_TYPES } from "@bifrost/shared";
import { plain, portField, type FormSpec } from "./spec-form";

export const ec2Spec: FormSpec = {
  sections: [
    {
      title: "Instance",
      fields: [
        { type: "name", key: "instanceName", label: "Name (Name tag)" },
        [{ type: "select", key: "instanceType", label: "Type", options: plain(EC2_INSTANCE_TYPES) }, portField("appPort", "App port")],
        { type: "switch", key: "openToInternet", label: "Open port to the internet" },
      ],
    },
  ],
};
