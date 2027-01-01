import type { KeyAttribute } from "@bifrost/shared";
import { attr, block, lit, num, str, type Item } from "#server/features/terraform/domain/hcl.js";
import { statement, statementIdOf } from "#server/features/terraform/domain/aws/iam.js";
import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { ref, resource, settings } from "#server/features/terraform/domain/topology.js";
import { AwsBlockTerraform, type AwsAccessGrant } from "../contract.js";
import type { Output } from "#server/blocks/contract/terraform.js";

class DynamodbTerraform extends AwsBlockTerraform {
  resources(_t: Topology, table: NamedNode): Item[] {
    const s = settings.dynamodb(table);
    const provisioned = s.billingMode === "PROVISIONED";
    const keys = s.sortKey ? [s.partitionKey, s.sortKey] : [s.partitionKey];
    return [
      resource("aws_dynamodb_table", table, [
        attr("name", str(table.resourceName)),
        attr("billing_mode", str(s.billingMode)),
        ...(provisioned ? [attr("read_capacity", num(s.readCapacity)), attr("write_capacity", num(s.writeCapacity))] : []),
        attr("hash_key", lit(s.partitionKey.name)),
        ...(s.sortKey ? [attr("range_key", lit(s.sortKey.name))] : []),
        ...keys.map((key) => this.keyAttributeBlock(key)),
      ]),
    ];
  }

  outputs(n: NamedNode): Output[] {
    return [{ suffix: "table_name", value: ref("aws_dynamodb_table", n, "name"), description: `Table name of ${n.label}` }];
  }

  override grant(to: NamedNode): AwsAccessGrant {
    return {
      statements: [
        statement(
          `ReadWrite${statementIdOf(to)}`,
          ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem", "dynamodb:Query"],
          [ref("aws_dynamodb_table", to, "arn")],
        ),
      ],
      env: [[`${to.envPrefix}_TABLE_NAME`, ref("aws_dynamodb_table", to, "name")]],
      summary: "table read/write + table name env var",
    };
  }

  private keyAttributeBlock(key: KeyAttribute): Item {
    return block("attribute", [], [attr("name", lit(key.name)), attr("type", str(key.type))]);
  }
}

export const dynamodbTerraform = new DynamodbTerraform();
