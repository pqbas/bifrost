import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AdoptableType } from "@bifrost/shared";
import { unreadableDetail } from "../../../../src/features/deploy/adoption/domain/texts.js";
import { AwsOwnership } from "../../../../src/features/deploy/aws/adapters/aws-ownership.js";
import { GoogleOwnership } from "../../../../src/features/deploy/google/adapters/google-ownership.js";
import { FakeGoogle } from "../../../deploy-fakes.js";

const signal = new AbortController().signal;
const SECRET = "secret-token";
let dir = "";

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "bifrost-tags-"));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

async function command(script: string): Promise<string> {
  const file = join(dir, "tool");
  await writeFile(file, `#!/bin/sh\n${script}\n`);
  await chmod(file, 0o755);
  return file;
}

const failureOf = (work: Promise<unknown>): Promise<string> => work.then(() => "no failure", unreadableDetail);

describe("AWS", () => {
  const place = { profile: "default", region: "us-east-1", account: "111111111111" };
  const read = async (type: AdoptableType, answers: string) =>
    new AwsOwnership(await command(`case "$1 $2" in\n"sts get-caller-identity") echo '{"account":"111111111111"}';;\n${answers}\n*) exit 9;;\nesac`)).readTags(
      { projectId: "p1", address: `${type}.orders`, type, name: "orders", place },
      signal,
    );
  const refuse = (name: string): string => `echo "An error occurred (${name}) when calling ${SECRET}" >&2; exit 254;;`;

  test("reads the tags of each type", async () => {
    const list = `echo '{"tags":[{"Key":"Project","Value":"shop"}]}';;`;
    expect(await read("aws_iam_role", `"iam list-role-tags") ${list}`)).toEqual({ Project: "shop" });
    expect(await read("aws_lambda_function", `"lambda get-function") echo '{"tags":{"Project":"shop"},"tagsError":null}';;`)).toEqual({ Project: "shop" });
    expect(await read("aws_dynamodb_table", `"dynamodb describe-table") echo '{"arn":"arn:table"}';;\n"dynamodb list-tags-of-resource") ${list}`)).toEqual({ Project: "shop" });
  });

  test("no tags is not the same as no resource", async () => {
    expect(await read("aws_iam_role", `"iam list-role-tags") echo '{"tags":[]}';;`)).toEqual({});
    expect(await read("aws_lambda_function", `"lambda get-function") echo '{"tags":null,"tagsError":null}';;`)).toEqual({});
    expect(await read("aws_iam_role", `"iam list-role-tags") ${refuse("NoSuchEntity")}`)).toBeNull();
    expect(await read("aws_dynamodb_table", `"dynamodb describe-table") ${refuse("ResourceNotFoundException")}`)).toBeNull();
  });

  test("what can't be read fails without telling secrets", async () => {
    const denied = "the current account has no permission to read them";
    expect(await failureOf(read("aws_iam_role", `"iam list-role-tags") ${refuse("AccessDenied")}`))).toBe(denied);
    expect(await failureOf(read("aws_lambda_function", `"lambda get-function") echo '{"tags":null,"tagsError":{"ErrorCode":"AccessDenied"}}';;`))).toBe(denied);
    expect(await failureOf(read("aws_iam_role", `"iam list-role-tags") ${refuse("Strange")}`))).toBe("exit code 254");
  });

  test("another account is never read", async () => {
    const reader = new AwsOwnership(await command(`echo '{"account":"222222222222"}'`));
    expect(await failureOf(reader.readTags({ projectId: "p1", address: "aws_iam_role.a", type: "aws_iam_role", name: "a", place }, signal))).toContain("credentials");
  });
});

describe("Google Cloud", () => {
  const place = { project: "shop-dev", region: "us-central1" };
  const read = async (status: number, body: unknown, asked: string[] = []) =>
    new GoogleOwnership(await command(`echo ${SECRET}`), new FakeGoogle(), async (url) => {
      asked.push(url);
      return Response.json(body, { status });
    }).readTags({ projectId: "p1", address: "google_api_gateway_api.orders", type: "google_api_gateway_api", name: "orders", place }, signal);

  test("reads the labels of the API", async () => {
    const asked: string[] = [];
    expect(await read(200, { labels: { project: "shop" } }, asked)).toEqual({ project: "shop" });
    expect(asked).toEqual(["https://apigateway.googleapis.com/v1/projects/shop-dev/locations/global/apis/orders"]);
  });

  test("tells no labels, no resource and no permission apart", async () => {
    expect(await read(200, {})).toEqual({});
    expect(await read(404, {})).toBeNull();
    expect(await failureOf(read(403, { error: { message: SECRET } }))).toContain("no permission");
    expect(await failureOf(read(500, { error: { message: SECRET } }))).toBe("HTTP status 500");
  });
});
