import { describe, expect, test } from "bun:test";
import type { OwnedExpected } from "../../../../src/features/deploy/check/domain/model.js";
import { expectedNames, resolveName } from "../../../../src/features/deploy/check/domain/generated-names.js";
import { matchOrphan } from "../../../../src/features/deploy/check/domain/sync.js";
import { generateTerraform } from "../../../../src/features/terraform/domain/generate.js";
import { emptyWorkspace, node } from "../../../fixtures.js";

const expected = (type: string, address: string, name: string, prefix = false): OwnedExpected => ({ type, address: `${type}.${address}`, name, prefix, nodeIds: [address] });
const found = (type: string, name: string) => ({ type, name, id: `${type}/${name}` });
const BUCKET = "aws_s3_bucket";
const QUEUE = "aws_sqs_queue";

describe("block of an orphan", () => {
  test("a fixed name must be equal and of the same type", () => {
    const list = [expected(QUEUE, "orders", "orders")];
    expect(matchOrphan(found(QUEUE, "orders"), [list])?.address).toBe("aws_sqs_queue.orders");
    expect(matchOrphan(found(QUEUE, "orders-2"), [list])).toBeNull();
    expect(matchOrphan(found("aws_sns_topic", "orders"), [list])).toBeNull();
  });

  test("a generated end compares only the fixed part, if a single one fits", () => {
    const orders = expected(BUCKET, "orders", "orders-", true);
    const europe = expected(BUCKET, "orders_eu", "orders-eu-", true);
    expect(matchOrphan(found(BUCKET, "orders-123"), [[orders, europe]])).toBe(orders);
    expect(matchOrphan(found(BUCKET, "orders-eu-123"), [[orders, europe]])).toBeNull();
  });

  test("the diagram goes before the runs", () => {
    const drawn = expected(QUEUE, "new", "orders");
    const deployed = expected(QUEUE, "old", "orders");
    expect(matchOrphan(found(QUEUE, "orders"), [[drawn], [deployed]])).toBe(drawn);
    expect(matchOrphan(found(QUEUE, "orders"), [[], [deployed]])).toBe(deployed);
  });
});

describe("generated names", () => {
  const variables = { project: "shop", gcp_project: "shop-dev" };

  test("resolves the forms that the generator writes", () => {
    expect(resolveName('"${var.project}-orders"', variables)).toBe("shop-orders");
    expect(resolveName('trimsuffix(substr("${var.project}-orders", 0, 5), "-")', variables)).toBe("shop");
    expect(resolveName('format("%s-", "${var.project}")', variables)).toBe("shop-");
  });

  test("anything else has no expected name", () => {
    expect(resolveName('"config-${substr(sha256(local.api), 0, 12)}"', variables)).toBeNull();
    expect(resolveName("aws_iam_role.web.name", variables)).toBeNull();
  });

  test("names the resources of both clouds", () => {
    const diagram = { ...emptyWorkspace(), nodes: [node("q", "sqs", "Orders"), node("b", "s3", "Files"), node("g", "cloudStorage", "Media"), node("s", "cloudRun", "Web")] };
    const { files } = generateTerraform(diagram, { projectName: "Shop" });
    const aws = expectedNames("aws", files, { aws_region: "us-east-1" });
    const gcp = expectedNames("gcp", files, { gcp_project: "shop-dev", gcp_region: "us-central1" });
    expect(aws.find((r) => r.address === "aws_sqs_queue.orders")).toMatchObject({ name: "shop-orders", prefix: false });
    expect(aws.find((r) => r.type === BUCKET)).toMatchObject({ name: "shop-files-", prefix: true });
    expect(gcp.find((r) => r.address === "google_storage_bucket.media")?.name).toBe("shop-dev-shop-media");
    expect(gcp.find((r) => r.type === "google_cloud_run_v2_service")?.name).toBe("shop-web");
  });
});
