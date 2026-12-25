import { RDS_ENGINE_VERSIONS, RDS_INSTANCE_CLASSES, RDS_STORAGE_LIMITS } from "@bifrost/shared";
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
        { type: "int", key: "allocatedStorageGb", label: "Almacenamiento", suffix: "GB", limits: RDS_STORAGE_LIMITS },
        [
          { type: "text", key: "databaseName", label: "Base de datos", mono: true },
          { type: "text", key: "masterUsername", label: "Usuario maestro", mono: true },
        ],
      ],
      note: "RDS genera la contraseña y la guarda en Secrets Manager. Una sola zona, sin respaldos ni snapshot final, para que el stack se destruya limpio.",
    },
  ],
};
