import type { AwsIdentity, AwsTarget } from "@bifrost/shared";

export interface AwsAccounts {
  profiles(): Promise<string[]>;
  identity(target: AwsTarget): Promise<AwsIdentity>;
}

export interface SecretValues {
  put(target: AwsTarget, secretArn: string, value: string, keyLabel: string): Promise<void>;
}
