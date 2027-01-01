import { AWS_ACCESS_TARGETS } from "./access.js";
import { PORT_LIMITS } from "../common.js";
import { checkInt, checkName, choice, compact, number, overridesOf, pattern, text } from "../fields.js";
import { derivedName } from "./fields.js";
import { defineAwsBlock } from "./contract.js";
import type { Settings } from "../kind.js";

export const FARGATE_SIZES = ["256/512", "256/1024", "512/1024", "512/2048", "1024/2048", "1024/4096", "2048/4096", "4096/8192"] as const;
export type FargateSize = (typeof FARGATE_SIZES)[number];

export interface FargateProperties {
  kind: "fargate";
  serviceName?: string;
  image?: string;
  containerPort?: number;
  size?: FargateSize;
  desiredCount?: number;
}

export type FargateSettings = Settings<FargateProperties, "serviceName">;

export const FARGATE_DESIRED_COUNT_LIMITS = [0, 10] as const;

const defaults = { image: "public.ecr.aws/nginx/nginx:stable", containerPort: 80, size: "256/512", desiredCount: 1 } as const satisfies Omit<
  FargateSettings,
  "serviceName"
>;

export const fargateSettings = (p?: FargateProperties): FargateSettings => ({ ...defaults, ...overridesOf(p) });

export function fargateCpuMemory(size: FargateSize): { cpu: number; memoryMb: number } {
  const [cpu, memoryMb] = size.split("/").map(Number);
  return { cpu: cpu ?? 256, memoryMb: memoryMb ?? 512 };
}

export const FARGATE_DOCKERFILE = "Dockerfile";

export const fargateBlock = defineAwsBlock<FargateProperties, FargateSettings>()({
  kind: "fargate",
  provider: "aws",
  spec: {
    label: "Fargate",
    tech: "ECS service",
    terraformType: "aws_ecs_service",
    description: "Container service on ECS Fargate running a placeholder image.",
    category: "compute",
  },
  defaults,
  settings: fargateSettings,
  nameField: "serviceName",
  fields: {
    serviceName: derivedName("the service"),
    image: { type: "string", hint: "Container image.", default: defaults.image },
    containerPort: { type: "integer", hint: "Container port.", range: PORT_LIMITS, default: defaults.containerPort },
    size: { type: "enum", hint: "Task CPU/memory.", values: FARGATE_SIZES, default: defaults.size },
    desiredCount: { type: "integer", hint: "Running tasks.", range: FARGATE_DESIRED_COUNT_LIMITS, default: defaults.desiredCount },
  },
  parse: (i) =>
    compact<FargateProperties>({
      kind: "fargate",
      serviceName: text(i, "serviceName"),
      image: text(i, "image"),
      containerPort: number(i, "containerPort"),
      size: choice(i, "size", FARGATE_SIZES),
      desiredCount: number(i, "desiredCount"),
    }),
  validate: (p, errors) => {
    checkName(errors, "serviceName", p.serviceName, pattern(/^[A-Za-z0-9_-]{1,255}$/, "Up to 255 characters: letters, numbers, hyphens and underscores."));
    checkName(errors, "image", p.image, pattern(/^[\x21-\x7e]{1,255}$/, "An image like public.ecr.aws/nginx/nginx:stable, with no spaces."));
    checkInt(errors, "containerPort", p.containerPort, PORT_LIMITS);
    if (p.size !== undefined && !FARGATE_SIZES.includes(p.size)) errors.size = "Unsupported CPU and memory combination.";
    checkInt(errors, "desiredCount", p.desiredCount, FARGATE_DESIRED_COUNT_LIMITS);
  },
  handoff: "code",
  wiring: { targets: AWS_ACCESS_TARGETS, compute: true },
});
