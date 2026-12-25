import type { FormSpec } from "./spec-form";

export const s3Spec: FormSpec = {
  sections: [
    {
      title: "Bucket",
      fields: [
        { type: "name", key: "bucketName", label: "Nombre del bucket", hint: "Vacío: Terraform agrega un sufijo único a este prefijo." },
        { type: "switch", key: "versioning", label: "Versionado" },
      ],
      note: "Se vacía al destruir el stack (force_destroy).",
    },
  ],
};
