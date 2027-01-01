import { expect, test } from "bun:test";
import { declaredResources } from "../../../../src/features/deploy/check/domain/declared.js";
import { scanResources } from "../../../../src/features/deploy/check/domain/scan.js";
import { generateTerraform } from "../../../../src/features/terraform/domain/generate.js";
import { edge, emptyWorkspace, node } from "../../../fixtures.js";

test("keeps the properties that Terraform sets, without values or ignored ones", () => {
  const content = [
    'resource "aws_dynamodb_table" "orders" {',
    '  name = "orders"',
    "  tags = {",
    '    Name = "orders"',
    "  }",
    "  attribute {",
    '    name = "id"',
    "  }",
    "  read_capacity = 5",
    "  lifecycle {",
    "    ignore_changes = [read_capacity]",
    "  }",
    "}",
  ].join("\n");
  const [table] = scanResources([{ content }]);
  expect(table?.address).toBe("aws_dynamodb_table.orders");
  expect(table?.sets).toEqual(["name", "tags", "attribute.name"]);
});

test("a block without resources of its own takes those of its wires", () => {
  const diagram = { ...emptyWorkspace(), nodes: [node("fn", "lambda", "Reader"), node("ai", "textract", "Text")], edges: [edge("fn", "ai")] };
  const declared = declaredResources(generateTerraform(diagram, { projectName: "Shop" }).files, diagram);
  const nodesOf = (type: string) => declared.find((r) => r.type === type)?.nodeIds;
  expect(nodesOf("aws_iam_role_policy")).toEqual(["fn", "ai"]);
  expect(nodesOf("aws_cloudwatch_log_group")).toContain("fn");
});
