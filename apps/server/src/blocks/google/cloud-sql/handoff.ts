import { partSecretId } from "#server/features/terraform/domain/google/names.js";
import { settings } from "#server/features/terraform/domain/topology.js";
import { GCP_PROJECT_TEXT } from "#server/features/handoff/domain/google/context.js";
import { physical, title } from "#server/features/handoff/domain/context.js";
import { bullet, code, type DocInput } from "#server/features/handoff/domain/doc-kit.js";
import { configDoc } from "../docs.js";
import type { NamedNode, Topology, Connection } from "#server/features/terraform/domain/model.js";
import { GoogleBlockHandoff } from "../contract.js";
import type { EnvMeanings } from "#server/blocks/contract/handoff.js";

class CloudSqlHandoff extends GoogleBlockHandoff {
  override readonly buildRank = 0;

  doc(input: DocInput): string {
    const s = settings.cloudSql(input.n);
    return configDoc(input, {
      what: "PostgreSQL database. No network is authorized, so code connects through the Cloud SQL connector.",
      facts: [
        bullet("Version", `PostgreSQL ${s.engineVersion}`),
        bullet("Machine", code(s.tier)),
        bullet("Disk", `${s.storageGb} GB`),
        bullet("Database and user", `${code(s.databaseName)} and ${code(s.userName)}`),
      ],
      idle: "Nothing in the diagram uses it yet.",
      notes: [
        "Use the Cloud SQL connector of your language with the connection name. It signs in with the service account and encrypts the traffic.",
        "Terraform creates neither the user nor its password. A deploy from Bifrost creates the user, generates the password and keeps it in Secret Manager.",
        "Read the password at runtime with the secret name in the environment variable. Read it again when the database rejects it, because a deploy can change it.",
      ],
      extraSections: [
        {
          title: "Deploying without Bifrost",
          body: [
            "If you apply this repo without Bifrost, follow these steps after `terraform apply`, in this order.",
            "",
            `1. Generate a password and add it as a new version of the secret ${code(partSecretId(input.t, input.n, "password"))}.`,
            `2. Create the user ${code(s.userName)} in the instance ${code(physical(input.n, input.place))} with that same password, or change its password if the user already exists.`,
            "3. Restart the code that uses the database.",
            "",
            "Never put the password in Terraform, in the repo or in command arguments.",
          ].join("\n"),
        },
      ],
      decisions: ["Choose a migration tool and who runs it", "Set the size of the connection pool, because each instance of the code opens its own", "Decide on backups, high availability and maintenance window"],
    });
  }

  summary(_t: Topology, n: NamedNode): string {
    return `PostgreSQL ${settings.cloudSql(n).engineVersion}, schema and migrations to define.`;
  }

  override env(): EnvMeanings {
    return {
      CONNECTION_NAME: (to, place) => ({ meaning: `Connection name of ${title(to)}, for the Cloud SQL connector`, example: `${GCP_PROJECT_TEXT}:${place.gcpRegion}:${physical(to, place)}` }),
      DATABASE: (to) => ({ meaning: `Database in ${title(to)}`, example: settings.cloudSql(to).databaseName }),
      USER: (to) => ({ meaning: `User of ${title(to)}`, example: settings.cloudSql(to).userName }),
      PASSWORD_SECRET_NAME: (to, place) => ({ meaning: `Full name of the secret with the password of ${title(to)}. Read it at runtime, never log it`, example: `projects/${GCP_PROJECT_TEXT}/secrets/${place.project}-${to.tfName.replace(/_/g, "-")}--password` }),
    };
  }
}

export const cloudSqlHandoff = new CloudSqlHandoff();
