import { FARGATE_SIZES, fargateCpuMemory } from "@bifrost/shared";
import { portField, type FormSpec } from "./spec-form";

function fargateSizeLabel(size: (typeof FARGATE_SIZES)[number]): string {
  const { cpu, memoryMb } = fargateCpuMemory(size);
  return `${cpu / 1024} vCPU · ${memoryMb / 1024} GB`;
}

export const fargateSpec: FormSpec = {
  sections: [
    {
      title: "Servicio",
      fields: [
        { type: "name", key: "serviceName", label: "Nombre del servicio" },
        { type: "text", key: "image", label: "Imagen", mono: true },
        [portField("containerPort", "Puerto"), { type: "int", key: "desiredCount", label: "Tareas" }],
        { type: "select", key: "size", label: "Tamaño", options: FARGATE_SIZES.map((value) => ({ value, label: fargateSizeLabel(value) })) },
      ],
    },
  ],
};
