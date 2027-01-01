import type { AwsTarget } from "@bifrost/shared";

export const AWS_STRIPPED_ENV: readonly string[] = [
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "AWS_SESSION_TOKEN",
  "AWS_SECURITY_TOKEN",
  "AWS_DEFAULT_PROFILE",
  "AWS_DEFAULT_REGION",
  "AWS_PROFILE",
  "AWS_REGION",
  "TF_VAR_aws_region",
];

export const awsVariables = (aws: AwsTarget): Record<string, string> => ({ AWS_PROFILE: aws.profile, AWS_REGION: aws.region, AWS_SDK_LOAD_CONFIG: "1", AWS_PAGER: "" });

export const awsTerraformVariables = (aws: AwsTarget): Record<string, string> => ({ ...awsVariables(aws), TF_VAR_aws_region: aws.region });
