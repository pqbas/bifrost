import { FARGATE_SIZES, fargateCpuMemory } from "@bifrost/shared";
import { portField } from "../spec-form";
import { awsSpecInspector } from "./contract";

function fargateSizeLabel(size: (typeof FARGATE_SIZES)[number]): string {
  const { cpu, memoryMb } = fargateCpuMemory(size);
  return `${cpu / 1024} vCPU · ${memoryMb / 1024} GB`;
}

export const fargateInspector = awsSpecInspector("fargate", {
  sections: [
    {
      title: "Service",
      fields: [
        { type: "name", key: "serviceName", label: "Service name" },
        { type: "text", key: "image", label: "Image", mono: true },
        [portField("containerPort", "Port"), { type: "int", key: "desiredCount", label: "Tasks" }],
        { type: "select", key: "size", label: "Size", options: FARGATE_SIZES.map((value) => ({ value, label: fargateSizeLabel(value) })) },
      ],
    },
  ],
});
