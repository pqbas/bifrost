import type { KeyAttribute } from "@bifrost/shared";
import { attr, block, lit, num, str, type Item } from "../../../features/terraform/domain/hcl.js";
import { statement } from "../../../features/terraform/domain/iam.js";
import type { NamedNode, Topology } from "../../../features/terraform/domain/model.js";
import { ref, resource, settings } from "../../../features/terraform/domain/topology.js";
import type { TerraformBehavior } from "../../model.js";

const keyAttributeBlock = (key: KeyAttribute): Item => block("attribute", [], [attr("name", lit(key.name)), attr("type", str(key.type))]);

function resources(_t: Topology, table: NamedNode): Item[] {
  const s = settings.dynamodb(table);
  const provisioned = s.billingMode === "PROVISIONED";
  const keys = s.sortKey ? [s.partitionKey, s.sortKey] : [s.partitionKey];
  return [
    resource("aws_dynamodb_table", table, [
      attr("name", str(table.awsName)),
      attr("billing_mode", str(s.billingMode)),
      ...(provisioned ? [attr("read_capacity", num(s.readCapacity)), attr("write_capacity", num(s.writeCapacity))] : []),
      attr("hash_key", lit(s.partitionKey.name)),
      ...(s.sortKey ? [attr("range_key", lit(s.sortKey.name))] : []),
      ...keys.map(keyAttributeBlock),
    ]),
  ];
}

export const dynamodbTerraform: TerraformBehavior = {
  grant: (to) => ({
    statements: [
      statement(
        `ReadWrite${to.statementId}`,
        ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem", "dynamodb:Query"],
        [ref("aws_dynamodb_table", to, "arn")],
      ),
    ],
    env: [[`${to.envPrefix}_TABLE_NAME`, ref("aws_dynamodb_table", to, "name")]],
    summary: "table read/write + table name env var",
  }),
  resources,
  outputs: (n) => [{ suffix: "table_name", value: ref("aws_dynamodb_table", n, "name"), description: `Table name of ${n.label}` }],
};
