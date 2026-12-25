import { RDS_ENGINE_VERSIONS, RDS_INSTANCE_CLASSES } from "@bifrost/shared";
import { plain, type FormSpec } from "./spec-form";

export const rdsSpec: FormSpec = {
  sections: [
    {
      title: "PostgreSQL",
      fields: [
        { type: "name", key: "instanceIdentifier", label: "Identificador" },
        [
          { type: "select", key: "engineVersion", label: "Versión", options: RDS_ENGINE_VERSIONS.map((v) => ({ value: v, label: `PostgreSQL ${v}` })) },
          { type: "select", key: "instanceClass", label: "Clase", options: plain(RDS_INSTANCE_CLASSES) },
        ],
        { type: "int", key: "allocatedStorageGb", label: "Almacenamiento", suffix: "GB" },
        [
          { type: "text", key: "databaseName", label: "Base de datos", mono: true },
          { type: "text", key: "masterUsername", label: "Usuario maestro", mono: true },
        ],
      ],
    },
  ],
};
