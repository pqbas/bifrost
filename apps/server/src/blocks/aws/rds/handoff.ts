import type { NamedNode } from "../../../features/terraform/domain/model.js";
import { incoming, outgoing, settings } from "../../../features/terraform/domain/topology.js";
import { arnOf, physical, SAMPLE_ACCOUNT, title as plainTitle, type Place } from "../../../features/handoff/domain/context.js";
import { bullet, code, connectionEffect, fence, header, identity, sections, statusLine, title, todo, type DocInput } from "../../../features/handoff/domain/doc-kit.js";
import { json, SAMPLE_TIME, sampleMessage } from "../../../features/handoff/domain/events.js";
import type { HandoffBehavior } from "../../model.js";

function rdsDoc(input: DocInput): string {
  const { t, n, place } = input;
  const s = settings.rds(n);
  const users = incoming(t, n, "access");
  return sections(
    header(input, "PostgreSQL administrado. La contraseña maestra vive en Secrets Manager."),
    [
      identity(input, [bullet("Motor", `PostgreSQL ${s.engineVersion}`), bullet("Clase", code(s.instanceClass)), bullet("Base de datos", code(s.databaseName)), bullet("Usuario maestro", code(s.masterUsername))]),
      statusLine(input, "config"),
    ].join("\n"),
    "## Quién la usa",
    users.length ? users.map((c) => `- ${title(c.from)}, con host, puerto, nombre y ARN del secreto en variables de entorno.`).join("\n") : "Nadie la usa todavía en el diagrama.",
    "## Pendientes por decidir",
    [
      todo("Definir el esquema y una herramienta de migraciones, y quién las corre en cada despliegue"),
      todo("Crear un usuario de aplicación con permisos mínimos en vez de usar el maestro"),
      todo("Decidir respaldos, ventana de mantenimiento y Multi-AZ para producción"),
    ].join("\n"),
  );
}

export const rdsHandoff: HandoffBehavior = {
  doc: rdsDoc,
  summary: () => "Esquema y migraciones por definir.",
  buildRank: 1,
  arn: (name, place, account) => `arn:aws:rds:${place.region}:${account}:db:${name}`,
  env: {
    DB_HOST: (to, place) => ({ meaning: `Host de la base ${plainTitle(to)}`, example: `${physical(to, place)}.abcdefghijkl.${place.region}.rds.amazonaws.com` }),
    DB_PORT: (to) => ({ meaning: `Puerto de la base ${plainTitle(to)}`, example: "5432" }),
    DB_NAME: (to) => ({ meaning: `Nombre de la base de datos en ${plainTitle(to)}`, example: settings.rds(to).databaseName }),
    DB_SECRET_ARN: (to, place) => ({
      meaning: `ARN del secreto de Secrets Manager con el usuario y la contraseña maestros de ${plainTitle(to)}`,
      example: `arn:aws:secretsmanager:${place.region}:${SAMPLE_ACCOUNT}:secret:rds!db-0000-AbCdEf`,
    }),
  },
  sdk: {
    node: (env) => [
      'import { SecretsManagerClient, GetSecretValueCommand } from "@aws-sdk/client-secrets-manager";',
      `const secret = await new SecretsManagerClient({}).send(new GetSecretValueCommand({ SecretId: ${env("DB_SECRET_ARN")} }));`,
      "const { username, password } = JSON.parse(secret.SecretString);",
      `Conecta con un cliente PostgreSQL (por ejemplo "pg") a ${env("DB_HOST")}:${env("DB_PORT")}, base ${env("DB_NAME")}, con TLS.`,
    ],
    python: (env) => [
      "import boto3",
      `secret = json.loads(boto3.client("secretsmanager").get_secret_value(SecretId=${env("DB_SECRET_ARN")})["SecretString"])`,
      `Conecta con psycopg a ${env("DB_HOST")}:${env("DB_PORT")}, base ${env("DB_NAME")}, con secret["username"] y secret["password"] y sslmode=require.`,
    ],
  },
};
