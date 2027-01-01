import { expect, test } from "bun:test";
import { cloudOfResourceType, type AdoptedResource } from "@bifrost/shared";
import { importFile } from "../../../../src/features/deploy/adoption/domain/import-file.js";
import { storedRun } from "./runs.js";

const RUN = storedRun({ clouds: ["aws", "gcp"], gcp: { account: "ana@example.com", project: "shop-dev", region: "us-central1" } });

const resource = (type: string, name: string | null): AdoptedResource => ({ address: `${type}.orders`, type, cloud: cloudOfResourceType(type) ?? "aws", name, nodeIds: [], outcome: "pending", reason: null });

test("each type is imported with its own id", () => {
  const content = importFile([resource("aws_dynamodb_table", "t"), resource("aws_iam_role", "r"), resource("aws_lambda_function", "f"), resource("google_api_gateway_api", "a")], RUN);
  const imports = [...content.matchAll(/^import \{\n {2}to = (\S+)\n {2}id = (.+)\n\}/gm)].map(([, to, id]) => [to, id]);
  expect(imports).toEqual([
    ["aws_dynamodb_table.orders", '"t"'],
    ["aws_iam_role.orders", '"r"'],
    ["aws_lambda_function.orders", '"f"'],
    ["google_api_gateway_api.orders", '"projects/shop-dev/locations/global/apis/a"'],
  ]);
});

test("a name never becomes code", () => {
  expect(importFile([resource("aws_iam_role", '${file("x")}"\n')], RUN)).toContain('id = "$${file(\\"x\\")}\\"\\n"');
});

test("what has no name or no known id is refused", () => {
  expect(() => importFile([resource("aws_iam_role", null)], RUN)).toThrow();
  expect(() => importFile([resource("aws_s3_bucket", "b")], RUN)).toThrow();
});
