import { DEFAULT_AWS_PROFILE, type AwsIdentity, type AwsTarget, type CloudProvider } from "@bifrost/shared";
import { SimulatedSecrets } from "#server/features/deploy/adapters/simulated-secrets.js";
import type { AwsAccounts, SecretValues } from "../domain/ports.js";

const SIMULATED_ACCOUNT = "123456789012";

export class SimulatedAws implements AwsAccounts {
  async profiles(): Promise<string[]> {
    return [DEFAULT_AWS_PROFILE, "sandbox"];
  }

  async identity(target: AwsTarget): Promise<AwsIdentity> {
    return { account: SIMULATED_ACCOUNT, arn: `arn:aws:iam::${SIMULATED_ACCOUNT}:user/simulated-${target.profile}` };
  }
}

export const simulatedAwsSecrets = (failing: readonly CloudProvider[]): SecretValues => new SimulatedSecrets(failing.includes("aws") ? "aws" : null);
