import { attr, block, bool, comment, num, obj, raw, str, type Item } from "#server/features/terraform/domain/hcl.js";
import { GCP_REGION, partSecretId, PROJECT_REF } from "#server/features/terraform/domain/google/names.js";
import { googleResource, secretFullName, secretResource } from "#server/features/terraform/domain/google/resources.js";
import { notInUse } from "#server/features/terraform/domain/google/warnings.js";
import type { NamedNode, Topology, Connection } from "#server/features/terraform/domain/model.js";
import { ref, settings } from "#server/features/terraform/domain/topology.js";
import { GoogleBlockTerraform, type GoogleAccessGrant } from "../contract.js";
import type { Output } from "#server/blocks/contract/terraform.js";

const CONNECTION_NAME = "connection_name";
const PASSWORD_SECRET_NAME = "password_secret_name";

export const instanceOutput = (n: NamedNode): string => `${n.tfName}_${CONNECTION_NAME}`;
export const passwordSecretOutput = (n: NamedNode): string => `${n.tfName}_${PASSWORD_SECRET_NAME}`;

class CloudSqlTerraform extends GoogleBlockTerraform {
  resources(t: Topology, n: NamedNode): Item[] {
    const s = settings.cloudSql(n);
    return [
      comment("No network is authorized: code connects through the Cloud SQL connector, with its service account."),
      googleResource("google_sql_database_instance", n.tfName, [
        attr("name", str(n.resourceName)),
        attr("database_version", str(`POSTGRES_${s.engineVersion}`)),
        attr("region", GCP_REGION),
        attr("deletion_protection", bool(false)),
        block("settings", [], [
          attr("edition", str("ENTERPRISE")),
          attr("tier", str(s.tier)),
          attr("disk_size", num(s.storageGb)),
          attr("deletion_protection_enabled", bool(false)),
          attr("user_labels", obj([["managed-by", str("bifrost")], ["project", raw("var.project")]])),
          block("ip_configuration", [], [attr("ipv4_enabled", bool(true))]),
        ]),
      ]),
      comment("Deleting the instance deletes the database, so Terraform lets go of it first."),
      googleResource("google_sql_database", n.tfName, [
        attr("name", str(s.databaseName)),
        attr("instance", ref("google_sql_database_instance", n, "name")),
        attr("deletion_policy", str("ABANDON")),
      ]),
      comment(
        "Holds the password of the database user. It has no version here, so the value is never in Terraform code or state.\nBifrost creates the user, sets its password and adds it to this secret after apply.",
      ),
      secretResource(this.passwordOf(n), partSecretId(t, n, "password")),
    ];
  }

  outputs(n: NamedNode): Output[] {
    return [
      { suffix: CONNECTION_NAME, value: ref("google_sql_database_instance", n, "connection_name"), description: `Connection name of ${n.label}, for the Cloud SQL connector` },
      { suffix: PASSWORD_SECRET_NAME, value: secretFullName(this.passwordOf(n)), description: `Secret with the password of ${n.label}` },
    ];
  }

  override warnings(t: Topology, n: NamedNode): string[] {
    return notInUse(t, n);
  }

  override grant(to: NamedNode): GoogleAccessGrant {
    return {
      roles: [
        {
          role: "roles/cloudsql.client",
          scope: {
            on: "project",
            condition: {
              title: `Only ${to.tfName}`,
              expression: `resource.type == "sqladmin.googleapis.com/Instance" && resource.name == "projects/${PROJECT_REF}/instances/\${google_sql_database_instance.${to.tfName}.name}"`,
            },
          },
        },
        { role: "roles/secretmanager.secretAccessor", scope: { on: "secret", secret: secretFullName(this.passwordOf(to)) } },
      ],
      env: [
        [`${to.envPrefix}_CONNECTION_NAME`, ref("google_sql_database_instance", to, "connection_name")],
        [`${to.envPrefix}_DATABASE`, ref("google_sql_database", to, "name")],
        [`${to.envPrefix}_USER`, str(settings.cloudSql(to).userName)],
        [`${to.envPrefix}_PASSWORD_SECRET_NAME`, secretFullName(this.passwordOf(to))],
      ],
      summary: "roles/cloudsql.client on this instance and read access to its password + connection env vars",
    };
  }

  apis(): readonly string[] {
    return ["sqladmin", "secretmanager"];
  }

  private passwordOf(n: NamedNode): string {
    return `${n.tfName}__password`;
  }
}

export const cloudSqlTerraform = new CloudSqlTerraform();
