import { CLOUD_RUN_SIZES, cloudRunCpuMemory, type CloudRunSize } from "@bifrost/shared";
import { environment, name, portField, publicAccess } from "../spec-form";
import { googleSpecInspector } from "./contract";

function sizeLabel(size: CloudRunSize): string {
  const { cpu, memoryMb } = cloudRunCpuMemory(size);
  return `${cpu} vCPU · ${memoryMb >= 1024 ? `${memoryMb / 1024} GiB` : `${memoryMb} MiB`}`;
}

export const cloudRunInspector = googleSpecInspector("cloudRun", {
  sections: [
    {
      title: "Service",
      fields: [
        name("serviceName", "Service name"),
        { type: "text", key: "image", label: "Image", mono: true },
        [portField("containerPort", "Port"), { type: "select", key: "size", label: "Size", options: CLOUD_RUN_SIZES.map((value) => ({ value, label: sizeLabel(value) })) }],
        [
          { type: "int", key: "minInstances", label: "Min instances" },
          { type: "int", key: "maxInstances", label: "Max instances" },
        ],
        publicAccess,
      ],
    },
    environment,
  ],
});
