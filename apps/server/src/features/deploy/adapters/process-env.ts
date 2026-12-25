import type { AwsTarget } from "@bifrost/shared";

const STRIPPED_ENV = [
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "AWS_SESSION_TOKEN",
  "AWS_SECURITY_TOKEN",
  "AWS_DEFAULT_PROFILE",
  "AWS_DEFAULT_REGION",
  "AWS_PROFILE",
  "AWS_REGION",
  "TF_CLI_ARGS",
  "TF_CLI_ARGS_plan",
  "TF_CLI_ARGS_apply",
  "TF_CLI_ARGS_init",
  "TF_WORKSPACE",
  "TF_DATA_DIR",
];

export function awsEnv(base: Record<string, string | undefined>, aws: AwsTarget): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(base)) if (v !== undefined && !STRIPPED_ENV.includes(k)) env[k] = v;
  return { ...env, AWS_PROFILE: aws.profile, AWS_REGION: aws.region, AWS_SDK_LOAD_CONFIG: "1", AWS_PAGER: "" };
}

export function terraformEnv(base: Record<string, string | undefined>, aws: AwsTarget, pluginCache: string): Record<string, string> {
  return {
    ...awsEnv(base, aws),
    TF_VAR_aws_region: aws.region,
    TF_IN_AUTOMATION: "1",
    TF_INPUT: "0",
    CHECKPOINT_DISABLE: "1",
    TF_PLUGIN_CACHE_DIR: pluginCache,
    TF_PLUGIN_CACHE_MAY_BREAK_DEPENDENCY_LOCK_FILE: "true",
  };
}
