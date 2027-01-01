import { PORT_LIMITS, type EnvVar } from "../common.js";
import { checkEnvironment, checkInt, checkName, choice, compact, environment, flag, lowerHyphenName, number, overridesOf, pattern, text } from "../fields.js";
import { derivedGoogleName } from "./names.js";
import { defineGoogleBlock } from "./contract.js";
import type { Settings } from "../kind.js";
import { googleReservedEnv } from "./names.js";

export const CLOUD_RUN_SIZES = ["1/512", "1/1024", "1/2048", "2/2048", "2/4096", "4/4096", "4/8192"] as const;
export type CloudRunSize = (typeof CLOUD_RUN_SIZES)[number];

export interface CloudRunProperties {
  kind: "cloudRun";
  serviceName?: string;
  image?: string;
  containerPort?: number;
  size?: CloudRunSize;
  minInstances?: number;
  maxInstances?: number;
  publicAccess?: boolean;
  environment?: EnvVar[];
}

export type CloudRunSettings = Settings<CloudRunProperties, "serviceName" | "image">;

export const CLOUD_RUN_LIMITS = { minInstances: [0, 10], maxInstances: [1, 100] } as const;

const NAME_MAX = 49;
const defaults = { containerPort: 8080, size: "1/512", minInstances: 0, maxInstances: 10, publicAccess: false } as const satisfies Omit<
  CloudRunSettings,
  "serviceName" | "image" | "environment"
>;

export const cloudRunSettings = (p?: CloudRunProperties): CloudRunSettings => ({ ...defaults, environment: [], ...overridesOf(p) });

export function cloudRunCpuMemory(size: CloudRunSize): { cpu: number; memoryMb: number } {
  const [cpu, memoryMb] = size.split("/").map(Number);
  return { cpu: cpu ?? 1, memoryMb: memoryMb ?? 512 };
}

export const cloudRunBlock = defineGoogleBlock<CloudRunProperties, CloudRunSettings>()({
  kind: "cloudRun",
  provider: "gcp",
  spec: {
    label: "Cloud Run",
    tech: "container service",
    terraformType: "google_cloud_run_v2_service",
    description: "Container service with its own URL. Runs the code in its folder or an image you choose.",
    category: "compute",
  },
  defaults,
  settings: cloudRunSettings,
  nameField: "serviceName",
  derivedName: { max: NAME_MAX },
  fields: {
    serviceName: derivedGoogleName("the service"),
    image: { type: "string", hint: "Container image to run. If empty, Google builds the code in the block's folder on each deploy." },
    containerPort: { type: "integer", hint: "Port the container listens on.", range: PORT_LIMITS, default: defaults.containerPort },
    size: { type: "enum", hint: "vCPU and memory in MiB of each instance.", values: CLOUD_RUN_SIZES, default: defaults.size },
    minInstances: { type: "integer", hint: "Instances kept running with no traffic.", range: CLOUD_RUN_LIMITS.minInstances, default: defaults.minInstances },
    maxInstances: { type: "integer", hint: "Most instances it can scale to. Not below minInstances.", range: CLOUD_RUN_LIMITS.maxInstances, default: defaults.maxInstances },
    publicAccess: { type: "boolean", hint: "Lets anyone on the internet call its URL.", default: defaults.publicAccess },
    environment: { type: "envVars", hint: "Extra environment variables as [{key, value}]. Connections already add their own.", default: [] },
  },
  parse: (i) =>
    compact<CloudRunProperties>({
      kind: "cloudRun",
      serviceName: text(i, "serviceName"),
      image: text(i, "image"),
      containerPort: number(i, "containerPort"),
      size: choice(i, "size", CLOUD_RUN_SIZES),
      minInstances: number(i, "minInstances"),
      maxInstances: number(i, "maxInstances"),
      publicAccess: flag(i, "publicAccess"),
      environment: environment(i),
    }),
  validate: (p, errors) => {
    checkName(errors, "serviceName", p.serviceName, lowerHyphenName(NAME_MAX));
    checkName(errors, "image", p.image, pattern(/^[\x21-\x7e]{1,255}$/, "An image like us-docker.pkg.dev/project/repo/app:v1, with no spaces."));
    checkInt(errors, "containerPort", p.containerPort, PORT_LIMITS);
    if (p.size !== undefined && !CLOUD_RUN_SIZES.includes(p.size)) errors.size = "Unsupported CPU and memory combination.";
    checkInt(errors, "minInstances", p.minInstances, CLOUD_RUN_LIMITS.minInstances);
    checkInt(errors, "maxInstances", p.maxInstances, CLOUD_RUN_LIMITS.maxInstances);
    const { minInstances, maxInstances } = cloudRunSettings(p);
    if (!errors.minInstances && !errors.maxInstances && maxInstances < minInstances) errors.maxInstances = `Can't be below the minimum of ${minInstances}.`;
    checkEnvironment(errors, p.environment, googleReservedEnv);
  },
  handoff: "code",
  wiring: {
    targets: {
      firestore: "access",
      cloudSql: "access",
      memorystore: "access",
      cloudStorage: "access",
      pubsub: "access",
      workflows: "access",
      vertexAi: "access",
      externalService: "access",
    },
  },
});
