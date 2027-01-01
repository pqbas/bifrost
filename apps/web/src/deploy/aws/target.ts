import type { DeployStatusResponse } from "@bifrost/shared";
import type { DeploySnapshot } from "../store";
import { isLocked, type TargetCloud } from "../target-cloud";

/** Account of the AWS resources, when the chosen profile points to another one. */
export function otherAwsAccount({ identities }: DeploySnapshot, status: DeployStatusResponse): string | null {
  const { aws } = identities;
  const account = isLocked(status, "aws") ? status.deployment?.account : null;
  return account && aws.state === "ready" && aws.identity.account !== account ? account : null;
}

export const awsTarget: TargetCloud = {
  key: ({ profile, region }) => `${profile}@${region}`,
  place: ({ profile, region }) => [profile, region],
  confirm: ({ aws }) => (aws.state === "ready" ? { account: aws.identity.account } : null),
  isWrong: (state, status) => otherAwsAccount(state, status) !== null,
};
