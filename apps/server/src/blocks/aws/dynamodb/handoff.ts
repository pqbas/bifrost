import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { incoming, settings } from "#server/features/terraform/domain/topology.js";
import { physical, title as plainTitle, type Place } from "#server/features/handoff/domain/context.js";
import { bullet, code, fence, header, identity, sections, statusLine, title, todo, type DocInput } from "#server/features/handoff/domain/doc-kit.js";
import { json } from "#server/features/handoff/domain/events.js";
import type { Item } from "#server/features/terraform/domain/hcl.js";
import { AwsBlockHandoff } from "../contract.js";
import type { EnvMeanings, SdkHints } from "#server/blocks/contract/handoff.js";

class DynamodbHandoff extends AwsBlockHandoff {
  override readonly buildRank = 0;

  doc(input: DocInput): string {
    const { t, n, place } = input;
    const s = settings.dynamodb(n);
    const users = incoming(t, n, "access");
    const item: Record<string, unknown> = { [s.partitionKey.name]: s.partitionKey.type === "N" ? 1001 : "ORDER#1001" };
    if (s.sortKey) item[s.sortKey.name] = s.sortKey.type === "N" ? 1 : "META";
    item.data = "...";
    return sections(
      header(input, "Key-value table. Its design depends on how it will be read."),
      [
        identity(input, [
          bullet("Partition key", `${code(s.partitionKey.name)} (${s.partitionKey.type})`),
          bullet("Sort key", s.sortKey ? `${code(s.sortKey.name)} (${s.sortKey.type})` : "none"),
          bullet("Billing", s.billingMode === "PAY_PER_REQUEST" ? "on demand" : `provisioned, ${s.readCapacity} reads and ${s.writeCapacity} writes`),
        ]),
        statusLine(input, "config"),
      ].join("\n"),
      "## Who uses it",
      users.length
        ? users.map((c) => `- ${title(c.from)}, with the variable ${code(`${n.envPrefix}_TABLE_NAME`)} and GetItem, PutItem, UpdateItem, DeleteItem and Query permissions.`).join("\n")
        : "Nothing in the diagram uses it yet.",
      "## Keys and access patterns",
      sections(
        "Before writing code, list every read and write the app needs and check that each one is served by the key or an index. Fill in this table.",
        ["| Access pattern | Operation | Key or index | Who |", "| --- | --- | --- | --- |", ...users.map((c) => `| (to define) | Query or GetItem | ${code(s.partitionKey.name)} | ${title(c.from)} |`), "| (to define) |  |  |  |"].join("\n"),
      ).trimEnd(),
      "### Sample item",
      fence("json", json(item)),
      "## Open decisions",
      [
        todo("Define the access patterns and, from them, the final keys (changing a key recreates the table)"),
        todo("Decide whether global secondary indexes are needed"),
        todo("Decide on TTL, point-in-time recovery (PITR) and deletion protection"),
        todo("Decide whether other services need to react to changes (DynamoDB Streams, not supported in Bifrost yet)"),
      ].join("\n"),
    );
  }

  summary(_t: Topology, n: NamedNode): string {
    return `Key ${settings.dynamodb(n).partitionKey.name}${settings.dynamodb(n).sortKey ? ` + ${settings.dynamodb(n).sortKey?.name}` : ""}, access patterns to define.`;
  }

  override arn(name: string, place: Place, account: string): string {
    return `arn:aws:dynamodb:${place.region}:${account}:table/${name}`;
  }

  override env(): EnvMeanings {
    return {
      TABLE_NAME: (to, place) => ({ meaning: `Name of the table ${plainTitle(to)}`, example: physical(to, place) }),
    };
  }

  override sdk(): SdkHints {
    return {
      node: (env) => [
        'import { DynamoDBClient } from "@aws-sdk/client-dynamodb";',
        'import { DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb";',
        "const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));",
        `await db.send(new PutCommand({ TableName: ${env("TABLE_NAME")}, Item: { pk: "id#1", data: "..." } }));`,
      ],
      python: (env) => ["import boto3", `table = boto3.resource("dynamodb").Table(${env("TABLE_NAME")})`, 'table.put_item(Item={"pk": "id#1", "data": "..."})'],
    };
  }
}

export const dynamodbHandoff = new DynamodbHandoff();
