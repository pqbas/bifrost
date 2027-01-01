import { maskAccount, principalOf } from "@bifrost/shared";
import type { DeployCloud } from "#server/features/deploy/services/deploy-cloud.js";
import type { AwsAccounts, SecretValues } from "../domain/ports.js";
import { awsRules, ensureAccountUnchanged, ensureConfirmedAccount, ensureRegionCanChange, ensureSameAccount } from "../domain/rules.js";

export interface AwsDeployDeps {
  aws: AwsAccounts;
  secrets?: SecretValues;
}

const secretName = (arn: string): string => arn.split(":secret:")[1]?.replace(/-[A-Za-z0-9]{6}$/, "") ?? arn;

export const awsDeploy = ({ aws, secrets }: AwsDeployDeps): DeployCloud => ({
  startRun: async ({ profile, region }) => ({ profile, region }),
  recheck: async (run) => ensureAccountUnchanged(run, (await aws.identity({ profile: run.profile, region: run.region })).account),
  prepare: async ({ run, say }, { confirmation, deployment }) => {
    const { profile, region } = run;
    say("info", `Checking the account of profile ${profile} in ${region}…`);
    ensureRegionCanChange(deployment, run);
    const { account, arn } = await aws.identity({ profile, region });
    ensureConfirmedAccount(confirmation.account ?? "", account);
    ensureSameAccount(deployment, account);
    say("ok", `Account ${maskAccount(account)}${arn ? ` (${principalOf(arn)})` : ""}, profile ${profile}, region ${region}.`);
    return { account, arn };
  },
  secretManager: "Secrets Manager",
  secretStore: (run) => {
    const target = awsRules.targetOf(run);
    return secrets && target ? { shown: secretName, put: (secret, value, keyLabel) => secrets.put(target, secret, value, keyLabel) } : null;
  },
  deployedTarget: ({ account, region, profile }) => ({ account, region, profile }),
  busyInReview: false,
});
