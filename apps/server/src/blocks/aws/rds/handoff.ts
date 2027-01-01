import { incoming, settings } from "#server/features/terraform/domain/topology.js";
import { SAMPLE_ACCOUNT } from "#server/features/handoff/domain/aws/context.js";
import { physical, title as plainTitle, type Place } from "#server/features/handoff/domain/context.js";
import { bullet, code, header, identity, sections, statusLine, title, todo, type DocInput } from "#server/features/handoff/domain/doc-kit.js";
import { json } from "#server/features/handoff/domain/events.js";
import { AwsBlockHandoff } from "../contract.js";
import type { EnvMeanings, SdkHints } from "#server/blocks/contract/handoff.js";

class RdsHandoff extends AwsBlockHandoff {
  override readonly buildRank = 1;

  doc(input: DocInput): string {
    const { t, n, place } = input;
    const s = settings.rds(n);
    const users = incoming(t, n, "access");
    return sections(
      header(input, "Managed PostgreSQL. The master password lives in Secrets Manager."),
      [
        identity(input, [bullet("Engine", `PostgreSQL ${s.engineVersion}`), bullet("Class", code(s.instanceClass)), bullet("Database", code(s.databaseName)), bullet("Master user", code(s.masterUsername))]),
        statusLine(input, "config"),
      ].join("\n"),
      "## Who uses it",
      users.length ? users.map((c) => `- ${title(c.from)}, with host, port, name and secret ARN in environment variables.`).join("\n") : "Nothing in the diagram uses it yet.",
      "## Open decisions",
      [
        todo("Define the schema and a migration tool, and who runs migrations on each deploy"),
        todo("Create an application user with least privilege instead of using the master user"),
        todo("Decide backups, maintenance window and Multi-AZ for production"),
      ].join("\n"),
    );
  }

  summary(): string {
    return "Schema and migrations to define.";
  }

  override arn(name: string, place: Place, account: string): string {
    return `arn:aws:rds:${place.region}:${account}:db:${name}`;
  }

  override env(): EnvMeanings {
    return {
      DB_HOST: (to, place) => ({ meaning: `Host of the database ${plainTitle(to)}`, example: `${physical(to, place)}.abcdefghijkl.${place.region}.rds.amazonaws.com` }),
      DB_PORT: (to) => ({ meaning: `Port of the database ${plainTitle(to)}`, example: "5432" }),
      DB_NAME: (to) => ({ meaning: `Name of the database in ${plainTitle(to)}`, example: settings.rds(to).databaseName }),
      DB_SECRET_ARN: (to, place) => ({
        meaning: `ARN of the Secrets Manager secret with the master user and password of ${plainTitle(to)}`,
        example: `arn:aws:secretsmanager:${place.region}:${SAMPLE_ACCOUNT}:secret:rds!db-0000-AbCdEf`,
      }),
    };
  }

  override sdk(): SdkHints {
    return {
      node: (env) => [
        'import { SecretsManagerClient, GetSecretValueCommand } from "@aws-sdk/client-secrets-manager";',
        `const secret = await new SecretsManagerClient({}).send(new GetSecretValueCommand({ SecretId: ${env("DB_SECRET_ARN")} }));`,
        "const { username, password } = JSON.parse(secret.SecretString);",
        `Connect with a PostgreSQL client (for example "pg") to ${env("DB_HOST")}:${env("DB_PORT")}, database ${env("DB_NAME")}, over TLS.`,
      ],
      python: (env) => [
        "import boto3",
        `secret = json.loads(boto3.client("secretsmanager").get_secret_value(SecretId=${env("DB_SECRET_ARN")})["SecretString"])`,
        `Connect with psycopg to ${env("DB_HOST")}:${env("DB_PORT")}, database ${env("DB_NAME")}, with secret["username"], secret["password"] and sslmode=require.`,
      ],
    };
  }
}

export const rdsHandoff = new RdsHandoff();
