import type { NamedNode } from "../../../features/terraform/domain/model.js";
import { incoming, outgoing, settings } from "../../../features/terraform/domain/topology.js";
import { arnOf, physical, SAMPLE_ACCOUNT, title as plainTitle, type Place } from "../../../features/handoff/domain/context.js";
import { bullet, code, connectionEffect, fence, header, identity, sections, statusLine, title, todo, type DocInput } from "../../../features/handoff/domain/doc-kit.js";
import { json, SAMPLE_TIME, sampleMessage } from "../../../features/handoff/domain/events.js";
import type { HandoffBehavior } from "../../model.js";

function dynamodbDoc(input: DocInput): string {
  const { t, n, place } = input;
  const s = settings.dynamodb(n);
  const users = incoming(t, n, "access");
  const item: Record<string, unknown> = { [s.partitionKey.name]: s.partitionKey.type === "N" ? 1001 : "PEDIDO#1001" };
  if (s.sortKey) item[s.sortKey.name] = s.sortKey.type === "N" ? 1 : "META";
  item.datos = "...";
  return sections(
    header(input, "Tabla clave-valor. Su diseño depende de cómo se va a leer."),
    [
      identity(input, [
        bullet("Clave de partición", `${code(s.partitionKey.name)} (${s.partitionKey.type})`),
        bullet("Clave de orden", s.sortKey ? `${code(s.sortKey.name)} (${s.sortKey.type})` : "ninguna"),
        bullet("Facturación", s.billingMode === "PAY_PER_REQUEST" ? "bajo demanda" : `aprovisionada, ${s.readCapacity} lecturas y ${s.writeCapacity} escrituras`),
      ]),
      statusLine(input, "config"),
    ].join("\n"),
    "## Quién la usa",
    users.length
      ? users.map((c) => `- ${title(c.from)}, con la variable ${code(`${n.envPrefix}_TABLE_NAME`)} y permisos de GetItem, PutItem, UpdateItem, DeleteItem y Query.`).join("\n")
      : "Nadie la usa todavía en el diagrama.",
    "## Claves y patrones de acceso",
    sections(
      "Antes de escribir código, listen cada lectura y escritura que necesita la app y comprueben que cada una se resuelve con la clave o con un índice. Completen esta tabla.",
      ["| Patrón de acceso | Operación | Clave o índice | Quién |", "| --- | --- | --- | --- |", ...users.map((c) => `| (por definir) | Query o GetItem | ${code(s.partitionKey.name)} | ${title(c.from)} |`), "| (por definir) |  |  |  |"].join("\n"),
    ).trimEnd(),
    "### Ítem de ejemplo",
    fence("json", json(item)),
    "## Pendientes por decidir",
    [
      todo("Definir los patrones de acceso y, con ellos, las claves definitivas (cambiar una clave recrea la tabla)"),
      todo("Decidir si hacen falta índices secundarios globales"),
      todo("Decidir TTL, respaldo continuo (PITR) y protección contra borrado"),
      todo("Decidir si otros servicios necesitan reaccionar a cambios (DynamoDB Streams, todavía no soportado en Bifrost)"),
    ].join("\n"),
  );
}

export const dynamodbHandoff: HandoffBehavior = {
  doc: dynamodbDoc,
  summary: (_t, n) =>
    `Clave ${settings.dynamodb(n).partitionKey.name}${settings.dynamodb(n).sortKey ? ` + ${settings.dynamodb(n).sortKey?.name}` : ""}, patrones de acceso por definir.`,
  buildRank: 0,
  arn: (name, place, account) => `arn:aws:dynamodb:${place.region}:${account}:table/${name}`,
  env: {
    TABLE_NAME: (to, place) => ({ meaning: `Nombre de la tabla ${plainTitle(to)}`, example: physical(to, place) }),
  },
  sdk: {
    node: (env) => [
      'import { DynamoDBClient } from "@aws-sdk/client-dynamodb";',
      'import { DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb";',
      "const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));",
      `await db.send(new PutCommand({ TableName: ${env("TABLE_NAME")}, Item: { pk: "id#1", data: "..." } }));`,
    ],
    python: (env) => ["import boto3", `table = boto3.resource("dynamodb").Table(${env("TABLE_NAME")})`, 'table.put_item(Item={"pk": "id#1", "data": "..."})'],
  },
};
