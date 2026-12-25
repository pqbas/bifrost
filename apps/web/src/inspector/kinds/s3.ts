import type { FormSpec } from "./spec-form";

export const s3Spec: FormSpec = {
  sections: [
    {
      title: "Bucket",
      fields: [
        { type: "name", key: "bucketName", label: "Nombre del bucket" },
        { type: "switch", key: "versioning", label: "Versionado" },
      ],
    },
  ],
};
