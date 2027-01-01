import { AWS_STRIPPED_ENV, awsTerraformVariables } from "../aws/adapters/env.js";
import type { CloudTargets } from "../domain/ports.js";
import { GOOGLE_STRIPPED_ENV, GOOGLE_STRIPPED_PREFIX, googleTerraformVariables } from "../google/adapters/env.js";

export type BaseEnv = Record<string, string | undefined>;

/** Whatever could point a tool at an account, project or region other than the one shown in the app. */
const STRIPPED_ENV: ReadonlySet<string> = new Set([
  ...AWS_STRIPPED_ENV,
  ...GOOGLE_STRIPPED_ENV,
  "TF_CLI_ARGS",
  "TF_CLI_ARGS_plan",
  "TF_CLI_ARGS_apply",
  "TF_CLI_ARGS_init",
  "TF_WORKSPACE",
  "TF_DATA_DIR",
]);

export function cleanEnv(base: BaseEnv): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(base)) if (v !== undefined && !STRIPPED_ENV.has(k) && !GOOGLE_STRIPPED_PREFIX.test(k)) env[k] = v;
  return env;
}

export function terraformEnv(base: BaseEnv, { aws, gcp }: CloudTargets, pluginCache: string): Record<string, string> {
  return {
    ...cleanEnv(base),
    ...(aws ? awsTerraformVariables(aws) : {}),
    ...(gcp ? googleTerraformVariables(base, gcp) : {}),
    TF_IN_AUTOMATION: "1",
    TF_INPUT: "0",
    CHECKPOINT_DISABLE: "1",
    TF_PLUGIN_CACHE_DIR: pluginCache,
    TF_PLUGIN_CACHE_MAY_BREAK_DEPENDENCY_LOCK_FILE: "true",
  };
}
