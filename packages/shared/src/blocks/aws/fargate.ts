import { PORT_LIMITS } from "../common.js";
import { checkInt, checkName, choice, compact, derivedName, number, overridesOf, pattern, text } from "../fields.js";
import { defineBlock, type Settings } from "../kind.js";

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

export const fargateBlock = defineBlock<FargateProperties, FargateSettings>()({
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
    serviceName: derivedName("el servicio"),
    image: { type: "string", hint: "Imagen del contenedor.", default: defaults.image },
    containerPort: { type: "integer", hint: "Puerto del contenedor.", range: PORT_LIMITS, default: defaults.containerPort },
    size: { type: "enum", hint: "CPU/memoria de la tarea.", values: FARGATE_SIZES, default: defaults.size },
    desiredCount: { type: "integer", hint: "Tareas en ejecución.", range: FARGATE_DESIRED_COUNT_LIMITS, default: defaults.desiredCount },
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
    checkName(errors, "serviceName", p.serviceName, pattern(/^[A-Za-z0-9_-]{1,255}$/, "Hasta 255 caracteres, letras, números, guiones y guiones bajos."));
    checkName(errors, "image", p.image, pattern(/^[\x21-\x7e]{1,255}$/, "Una imagen como public.ecr.aws/nginx/nginx:stable, sin espacios."));
    checkInt(errors, "containerPort", p.containerPort, PORT_LIMITS);
    if (p.size !== undefined && !FARGATE_SIZES.includes(p.size)) errors.size = "Combinación de CPU y memoria no soportada.";
    checkInt(errors, "desiredCount", p.desiredCount, FARGATE_DESIRED_COUNT_LIMITS);
  },
  handoff: "code",
  wiring: { compute: true },
});
