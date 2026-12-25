import type { FormSpec } from "./spec-form";

export const textractSpec: FormSpec = {
  sections: [
    {
      title: "Permisos",
      fields: [],
      note: "Textract no crea recursos. Una flecha desde una Lambda, EC2 o Fargate le da permisos para analizar documentos.",
    },
  ],
};
