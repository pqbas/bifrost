import type { EnvVar, RuntimeFamily } from "../common.js";
import { checkEnvironment, checkInt, checkName, choice, compact, environment, flag, lowerHyphenName, number, overridesOf, pattern, text } from "../fields.js";
import { derivedGoogleName } from "./names.js";
import { defineGoogleBlock } from "./contract.js";
import type { Settings } from "../kind.js";
import { googleReservedEnv } from "./names.js";

export const CLOUD_FUNCTIONS_RUNTIMES = ["nodejs24", "nodejs22", "python313", "python312"] as const;
export type CloudFunctionsRuntime = (typeof CLOUD_FUNCTIONS_RUNTIMES)[number];

export interface CloudFunctionsProperties {
  kind: "cloudFunctions";
  functionName?: string;
  runtime?: CloudFunctionsRuntime;
  entryPoint?: string;
  memoryMb?: number;
  timeoutSeconds?: number;
  maxInstances?: number;
  publicAccess?: boolean;
  environment?: EnvVar[];
}

export type CloudFunctionsSettings = Settings<CloudFunctionsProperties, "functionName">;

export const CLOUD_FUNCTIONS_LIMITS = { memoryMb: [256, 8192], timeoutSeconds: [1, 3600], maxInstances: [1, 100] } as const;

const NAME_MAX = 63;
const defaults = { runtime: "nodejs24", entryPoint: "handler", memoryMb: 512, timeoutSeconds: 60, maxInstances: 10, publicAccess: false } as const satisfies Omit<
  CloudFunctionsSettings,
  "functionName" | "environment"
>;

export const cloudFunctionsSettings = (p?: CloudFunctionsProperties): CloudFunctionsSettings => ({ ...defaults, environment: [], ...overridesOf(p) });

export const cloudFunctionsFamily = (runtime: CloudFunctionsRuntime): RuntimeFamily => (runtime.startsWith("python") ? "python" : "node");

export const cloudFunctionsBlock = defineGoogleBlock<CloudFunctionsProperties, CloudFunctionsSettings>()({
  kind: "cloudFunctions",
  provider: "gcp",
  spec: {
    label: "Cloud Functions",
    tech: "function",
    terraformType: "google_cloudfunctions2_function",
    description: "Serverless function (2nd gen) that runs your code on each request or event.",
    category: "compute",
  },
  defaults,
  settings: cloudFunctionsSettings,
  nameField: "functionName",
  derivedName: { max: NAME_MAX },
  fields: {
    functionName: derivedGoogleName("the function"),
    runtime: { type: "enum", hint: "Function runtime.", values: CLOUD_FUNCTIONS_RUNTIMES, default: defaults.runtime },
    entryPoint: { type: "string", hint: "Function the code exports, for example handler.", default: defaults.entryPoint },
    memoryMb: { type: "integer", hint: "Memory in MiB.", range: CLOUD_FUNCTIONS_LIMITS.memoryMb, default: defaults.memoryMb },
    timeoutSeconds: { type: "integer", hint: "Maximum time per request in seconds.", range: CLOUD_FUNCTIONS_LIMITS.timeoutSeconds, default: defaults.timeoutSeconds },
    maxInstances: { type: "integer", hint: "Most instances it can scale to.", range: CLOUD_FUNCTIONS_LIMITS.maxInstances, default: defaults.maxInstances },
    publicAccess: { type: "boolean", hint: "Lets anyone on the internet call its URL.", default: defaults.publicAccess },
    environment: { type: "envVars", hint: "Extra environment variables as [{key, value}]. Connections already add their own.", default: [] },
  },
  parse: (i) =>
    compact<CloudFunctionsProperties>({
      kind: "cloudFunctions",
      functionName: text(i, "functionName"),
      runtime: choice(i, "runtime", CLOUD_FUNCTIONS_RUNTIMES),
      entryPoint: text(i, "entryPoint"),
      memoryMb: number(i, "memoryMb"),
      timeoutSeconds: number(i, "timeoutSeconds"),
      maxInstances: number(i, "maxInstances"),
      publicAccess: flag(i, "publicAccess"),
      environment: environment(i),
    }),
  validate: (p, errors) => {
    checkName(errors, "functionName", p.functionName, lowerHyphenName(NAME_MAX));
    if (p.runtime !== undefined && !CLOUD_FUNCTIONS_RUNTIMES.includes(p.runtime)) errors.runtime = "Unsupported runtime.";
    checkName(errors, "entryPoint", p.entryPoint, pattern(/^[A-Za-z_][A-Za-z0-9_]{0,62}$/, "Up to 63 letters, numbers or underscores, not starting with a number."));
    checkInt(errors, "memoryMb", p.memoryMb, CLOUD_FUNCTIONS_LIMITS.memoryMb);
    checkInt(errors, "timeoutSeconds", p.timeoutSeconds, CLOUD_FUNCTIONS_LIMITS.timeoutSeconds);
    checkInt(errors, "maxInstances", p.maxInstances, CLOUD_FUNCTIONS_LIMITS.maxInstances);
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
