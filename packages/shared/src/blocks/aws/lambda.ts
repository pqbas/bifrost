import { checkInt, checkName, compact, derivedName, isEnv, number, oneOf, overridesOf, pick, text } from "../fields.js";
import type { EnvVar } from "../common.js";
import { defineBlock, type Settings } from "../kind.js";

export const LAMBDA_RUNTIMES = ["nodejs24.x", "nodejs22.x", "nodejs20.x", "python3.14", "python3.13", "python3.12"] as const;
export type LambdaRuntime = (typeof LAMBDA_RUNTIMES)[number];

export interface LambdaProperties {
  kind: "lambda";
  functionName?: string;
  runtime?: LambdaRuntime;
  handler?: string;
  memoryMb?: number;
  timeoutSeconds?: number;
  environment?: EnvVar[];
}

export type LambdaSettings = Settings<LambdaProperties, "functionName">;

export const LAMBDA_LIMITS = { memoryMb: [128, 10240], timeoutSeconds: [1, 900] } as const;

const defaults = { runtime: "nodejs22.x", handler: "index.handler", memoryMb: 512, timeoutSeconds: 30 } as const satisfies Omit<
  LambdaSettings,
  "functionName" | "environment"
>;

export function lambdaSettings(p?: LambdaProperties): LambdaSettings {
  return { ...defaults, environment: [], ...overridesOf(p) };
}

export type RuntimeFamily = "node" | "python";
export const runtimeFamily = (runtime: LambdaRuntime): RuntimeFamily => (runtime.startsWith("python") ? "python" : "node");

export function handlerParts(handler: string): { file: string; fn: string } {
  const dot = handler.lastIndexOf(".");
  return { file: handler.slice(0, dot), fn: handler.slice(dot + 1) };
}

export const lambdaEntryCandidates = (file: string, python: boolean): string[] =>
  python ? [`${file}.py`] : [`${file}.mjs`, `${file}.js`, `${file}.cjs`];

const RESERVED_ENV_KEYS = new Set([
  "_HANDLER",
  "_X_AMZN_TRACE_ID",
  "AWS_DEFAULT_REGION",
  "AWS_REGION",
  "AWS_EXECUTION_ENV",
  "AWS_LAMBDA_FUNCTION_NAME",
  "AWS_LAMBDA_FUNCTION_MEMORY_SIZE",
  "AWS_LAMBDA_FUNCTION_VERSION",
  "AWS_LAMBDA_INITIALIZATION_TYPE",
  "AWS_LAMBDA_LOG_GROUP_NAME",
  "AWS_LAMBDA_LOG_STREAM_NAME",
  "AWS_ACCESS_KEY",
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "AWS_SESSION_TOKEN",
  "AWS_LAMBDA_RUNTIME_API",
  "LAMBDA_TASK_ROOT",
  "LAMBDA_RUNTIME_DIR",
]);

const HANDLER = /^[A-Za-z0-9_]+(\/[A-Za-z0-9_]+)*\.[A-Za-z_][A-Za-z0-9_]*$/;

export const lambdaBlock = defineBlock<LambdaProperties, LambdaSettings>()({
  kind: "lambda",
  provider: "aws",
  spec: {
    label: "Lambda",
    tech: "function",
    terraformType: "aws_lambda_function",
    description: "Serverless function that runs your code on each event.",
    category: "compute",
  },
  defaults,
  settings: lambdaSettings,
  nameField: "functionName",
  fields: {
    functionName: derivedName("the function"),
    runtime: { type: "enum", hint: "Function runtime.", values: LAMBDA_RUNTIMES, default: defaults.runtime },
    handler: { type: "string", hint: "Format file.function, for example index.handler.", default: defaults.handler },
    memoryMb: { type: "integer", hint: "Memory in MB.", range: LAMBDA_LIMITS.memoryMb, default: defaults.memoryMb },
    timeoutSeconds: { type: "integer", hint: "Maximum time per invocation in seconds.", range: LAMBDA_LIMITS.timeoutSeconds, default: defaults.timeoutSeconds },
    environment: { type: "envVars", hint: "Extra environment variables as [{key, value}]. Connections already add their own.", default: [] },
  },
  parse: (i) =>
    compact<LambdaProperties>({
      kind: "lambda",
      functionName: text(i, "functionName"),
      runtime: pick(i, "runtime", oneOf(LAMBDA_RUNTIMES), `one of ${LAMBDA_RUNTIMES.join(", ")}`),
      handler: text(i, "handler"),
      memoryMb: number(i, "memoryMb"),
      timeoutSeconds: number(i, "timeoutSeconds"),
      environment: pick(i, "environment", isEnv, "a list of {key, value}")?.map(({ key, value }) => ({ key, value })),
    }),
  validate: (p, errors) => {
    checkName(errors, "functionName", p.functionName, (v) =>
      /^[A-Za-z0-9_-]{1,64}$/.test(v) ? null : "Up to 64 characters: only letters, numbers, hyphens and underscores.",
    );
    if (p.runtime !== undefined && !LAMBDA_RUNTIMES.includes(p.runtime)) errors.runtime = "Unsupported runtime.";
    checkName(errors, "handler", p.handler, (v) => (HANDLER.test(v) ? null : "Use the format file.function, for example index.handler."));
    checkInt(errors, "memoryMb", p.memoryMb, LAMBDA_LIMITS.memoryMb);
    checkInt(errors, "timeoutSeconds", p.timeoutSeconds, LAMBDA_LIMITS.timeoutSeconds);
    const seen = new Set<string>();
    (p.environment ?? []).forEach((v, i) => {
      const field = `environment.${i}.key`;
      if (!v.key) errors[field] = "Name is required.";
      else if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(v.key)) errors[field] = "Start with a letter and use letters, numbers or underscores.";
      else if (RESERVED_ENV_KEYS.has(v.key)) errors[field] = "Lambda reserves this name.";
      else if (seen.has(v.key)) errors[field] = "Duplicate name.";
      seen.add(v.key);
    });
  },
  handoff: "code",
  wiring: { compute: true, accessTarget: true },
});
