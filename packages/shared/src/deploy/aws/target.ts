export const AWS_REGIONS = [
  "us-east-1",
  "us-east-2",
  "us-west-1",
  "us-west-2",
  "ca-central-1",
  "sa-east-1",
  "mx-central-1",
  "eu-west-1",
  "eu-west-2",
  "eu-west-3",
  "eu-central-1",
  "eu-north-1",
  "eu-south-2",
  "ap-south-1",
  "ap-northeast-1",
  "ap-northeast-2",
  "ap-southeast-1",
  "ap-southeast-2",
] as const;

export const DEFAULT_AWS_PROFILE = "default";
export const DEFAULT_AWS_REGION = "us-east-1";
export const AWS_REGION_PATTERN = /^[a-z]{2}(-gov)?-[a-z]+-\d$/;
export const AWS_PROFILE_PATTERN = /^[\w.@+-]{1,64}$/;

export interface AwsTarget {
  profile: string;
  region: string;
}

export interface AwsIdentity {
  account: string;
  arn: string;
}

export function maskAccount(account: string): string {
  if (!account) return "";
  return account.length <= 4 ? account : `••••${account.slice(-4)}`;
}

export const maskAccountIds = (text: string): string => text.replace(/(?<!\d)\d{12}(?!\d)/g, maskAccount);

export function principalOf(arn: string): string {
  const tail = arn.split(":").slice(5).join(":");
  return tail.replace(/^assumed-role\//, "rol ").replace(/^user\//, "usuario ");
}
