import type { Diagram, GcpIdentity } from "@bifrost/shared";
import { instanceOutput, passwordSecretOutput } from "#server/blocks/google/cloud-sql/terraform.js";
import { InvalidInput, InvalidState } from "#server/shared/errors.js";
import { nameNodes } from "#server/features/terraform/domain/names.js";
import { settings as blockSettings, title } from "#server/features/terraform/domain/topology.js";
import type { DeployCloud } from "#server/features/deploy/services/deploy-cloud.js";
import { explainBillingFailure } from "../domain/billing-failure.js";
import { cleanupError, lastPart, legacyPasswordVersionAddress, migrationNotice } from "../domain/cloud-sql-password.js";
import type { CloudSqlPasswords, GoogleAccounts, GoogleSecretValues, PasswordCopies, SqlPasswordTarget } from "../domain/ports.js";
import { ensureConfirmedGoogle, ensureGoogleTargetCanChange, GCP_REQUIRED, googleRules } from "../domain/rules.js";
import { setCloudSqlPasswords } from "./cloud-sql-passwords.js";

export interface GoogleDeployDeps {
  /** Without it the server doesn't deploy to Google Cloud. */
  google?: GoogleAccounts;
  googleSecrets?: GoogleSecretValues;
  sqlPasswords?: CloudSqlPasswords;
  passwordCopies?: PasswordCopies;
}

export function googleAccounts({ google }: Pick<GoogleDeployDeps, "google">): GoogleAccounts {
  if (!google) throw new InvalidState("This Bifrost server can't deploy to Google Cloud.");
  return google;
}

function sqlPasswordTargets(diagram: Diagram): SqlPasswordTarget[] {
  return nameNodes(diagram.nodes)
    .filter((n) => n.kind === "cloudSql")
    .map((n) => ({
      nodeId: n.node.id,
      tfName: n.tfName,
      block: title(n),
      label: `${title(n)} password`,
      userName: blockSettings.cloudSql(n).userName,
      secretOutput: passwordSecretOutput(n),
      instanceOutput: instanceOutput(n),
    }));
}

export function googleDeploy(deps: GoogleDeployDeps): DeployCloud {
  const { googleSecrets, sqlPasswords, passwordCopies } = deps;

  async function confirmed(target: Parameters<GoogleAccounts["identity"]>[0], confirmation: GcpIdentity): Promise<GcpIdentity> {
    const current = await googleAccounts(deps).identity(target);
    ensureConfirmedGoogle(confirmation, current);
    return current;
  }

  return {
    startRun: async (settings, { confirmation, deployment }) => {
      if (!confirmation.gcp) throw new InvalidInput(GCP_REQUIRED);
      const gcp = await confirmed(settings.gcp, confirmation.gcp);
      ensureGoogleTargetCanChange(deployment, gcp);
      return { gcp };
    },
    recheck: async (run, settings) => {
      if (run.gcp) await confirmed(settings.gcp, run.gcp);
    },
    runWork: (diagram) => {
      const targets = sqlPasswordTargets(diagram);
      if (!targets.length) return {};
      if (!sqlPasswords) throw new InvalidState("This Bifrost server can't set the Cloud SQL passwords, so it can't deploy Cloud SQL.");
      return { sqlPasswords: targets };
    },
    /** The account and the project were checked right before the run started. */
    prepare: async ({ run: { gcp }, say }) => {
      if (gcp) say("ok", `Google account ${gcp.account}, project ${gcp.project}, region ${gcp.region}.`);
      return {};
    },
    planNotices: (run, { resources }) => {
      const deleted = new Set(resources.filter((r) => r.action === "delete").map((r) => r.address));
      return (run.sqlPasswords ?? []).filter((t) => deleted.has(legacyPasswordVersionAddress(t.tfName))).map(migrationNotice);
    },
    secretManager: "Google Secret Manager",
    secretStore: (run) => {
      const target = googleRules.targetOf(run);
      if (!googleSecrets || !target) return null;
      return {
        shown: (secret) => `${lastPart(secret, "/")} (Google Secret Manager)`,
        put: (secret, value, keyLabel) => googleSecrets.put(target, secret, value, keyLabel),
      };
    },
    afterKeys: async ({ projectId, run, signal, say }) => {
      const targets = run.sqlPasswords ?? [];
      if (!targets.length) return null;
      const target = googleRules.targetOf(run);
      if (!sqlPasswords || !target) return "This Bifrost server can't set the Cloud SQL passwords.";
      await setCloudSqlPasswords({ targets, outputs: run.outputs, passwords: sqlPasswords, target, projectId, signal, say });
      return null;
    },
    cleanUp: async (folder) => {
      const failed = (await passwordCopies?.clean(folder)) ?? [];
      return failed.length ? cleanupError(failed) : null;
    },
    explainFailure: ({ gcp }, error, errors) => (gcp ? explainBillingFailure(gcp.project, error, errors) : null),
    deployedTarget: ({ gcp }) => ({ gcp }),
    busyInReview: true,
  };
}
