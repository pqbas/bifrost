import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TerraformCommands, TerraformExecution } from "../../../../src/features/deploy/adapters/terraform-cli.js";
import { AwsReader } from "../../../../src/features/deploy/aws/adapters/aws-reader.js";
import { awsCheckFailure } from "../../../../src/features/deploy/aws/domain/check-failure.js";
import { driftOf, TerraformDrift, type CloudDrift, type DriftInput } from "../../../../src/features/deploy/check/adapters/terraform-drift.js";
import { TerraformTrackedState } from "../../../../src/features/deploy/check/adapters/terraform-state.js";
import type { TrackedResource } from "../../../../src/features/deploy/check/domain/model.js";
import { GoogleReader } from "../../../../src/features/deploy/google/adapters/google-reader.js";
import { googleCheckFailure, googleTerraformFailure, isApiDisabled } from "../../../../src/features/deploy/google/domain/check-failure.js";
import { googleErrors } from "../../../../src/features/deploy/google/domain/errors.js";
import { FakeGoogle } from "../../../deploy-fakes.js";

const PROJECT_ID = "project-1";
const signal = new AbortController().signal;
const noDrift: CloudDrift = { find: async () => ({ missing: [], differs: [] }) };
const tracked = (address: string, ids: string[] = []): TrackedResource => ({ address, type: address.split(".")[0] ?? "", ids, nodeIds: [] });

let dir = "";

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "bifrost-check-"));
  await mkdir(join(dir, "deploy"));
});

afterEach(() => rm(dir, { recursive: true, force: true }));

async function command(name: string, script: string): Promise<string> {
  const file = join(dir, name);
  await writeFile(file, `#!/bin/sh\n${script}\n`);
  await chmod(file, 0o755);
  return file;
}

describe("reasons of a failure", () => {
  test("AWS", () => {
    expect(awsCheckFailure("Unable to locate credentials", 253).code).toBe("login_required");
    expect(awsCheckFailure("An error occurred (ExpiredToken) when calling", 254).code).toBe("login_required");
    expect(awsCheckFailure("An error occurred (AccessDenied) when calling", 254).code).toBe("access_denied");
    expect(awsCheckFailure('Could not connect to the endpoint URL: "https://sts"', 255).code).toBe("no_answer");
    expect(awsCheckFailure("secret-value", 9)).toMatchObject({ code: "check_failed", detail: { reason: "exit code 9" } });
  });

  test("Google Cloud", () => {
    const codeOf = (err: Error) => googleCheckFailure(err, "gcloud").code;
    expect(codeOf(googleErrors.missing("gcloud"))).toBe("tool_missing");
    expect(codeOf(googleErrors.loginRequired())).toBe("login_required");
    expect(codeOf(googleErrors.projectInaccessible("ana@example.com", "shop"))).toBe("wrong_account");
    expect(codeOf(googleErrors.unreachable("could not connect to Google"))).toBe("no_answer");
    expect(codeOf(googleErrors.checkFailed("simulated failure"))).toBe("check_failed");
  });
});

describe("drift", () => {
  const declared = [{ address: "aws_sqs_queue.orders", type: "aws_sqs_queue", nodeIds: [], sets: ["delay_seconds", "policy"] }];
  const drift = (address: string, actions: string[], before: unknown, after: unknown) => ({ address, type: address.split(".")[0], change: { actions, before, after } });
  const base = { delay_seconds: 0, policy: '{"a":1,"b":2}', tags_all: {} };

  test("only what Terraform sets counts, with JSON texts compared as JSON", () => {
    const differs = (after: object) => driftOf({ resource_drift: [drift("aws_sqs_queue.orders", ["update"], base, { ...base, ...after })] }, "aws", declared).differs.length;
    expect(differs({ delay_seconds: 5 })).toBe(1);
    expect(differs({ tags_all: { team: "x" } })).toBe(1);
    expect(differs({ policy: '{ "b": 2, "a": 1 }' })).toBe(0);
    expect(differs({ url: "computed" })).toBe(0);
  });

  test("a deleted resource is missing", () => {
    expect(driftOf({ resource_drift: [drift("aws_sqs_queue.orders", ["delete"], base, null)] }, "aws", declared).missing).toEqual(["aws_sqs_queue.orders"]);
  });
});

interface Execution {
  args: readonly string[];
  state: { resources: { type: string; name: string }[]; outputs: object } | null;
}

class FakeTerraform implements TerraformCommands {
  readonly binary = "terraform";
  readonly executions: Execution[] = [];
  disabled: string | null = null;

  async execute(args: readonly string[], { cwd }: TerraformExecution) {
    const file = Bun.file(join(cwd, "terraform.tfstate"));
    const state = (await file.exists()) ? ((await file.json()) as Execution["state"]) : null;
    this.executions.push({ args, state });
    if (args[0] === "show") return { exitCode: 0, stdout: JSON.stringify({ resource_drift: [] }) };
    if (args[0] === "plan" && state?.resources.some((r) => `${r.type}.${r.name}` === this.disabled)) {
      const diagnostic = { severity: "error", summary: "Error 403: SERVICE_DISABLED", detail: "", address: this.disabled };
      return { exitCode: 1, stdout: JSON.stringify({ type: "diagnostic", diagnostic }) };
    }
    return { exitCode: 0, stdout: "" };
  }
}

describe("terraform during a check", () => {
  const resource = (type: string, name: string) => ({ mode: "managed", type, name, instances: [{ attributes: { id: `${name}-id`, name } }] });
  const state = {
    version: 4,
    outputs: { password: { value: "secret" } },
    resources: [resource("aws_sqs_queue", "orders"), resource("google_pubsub_topic", "events"), resource("google_redis_instance", "cache"), { ...resource("aws_vpc", "default"), mode: "data" }],
  };
  const input = (cloud: DriftInput["cloud"], resources: TrackedResource[]): DriftInput => ({
    cloud,
    projectId: PROJECT_ID,
    projectName: "Shop",
    folder: dir,
    tracked: resources,
    declared: [],
    targets: { aws: null, gcp: null },
    failure: googleTerraformFailure,
    isApiDisabled,
  });

  beforeEach(() => writeFile(join(dir, "deploy", "terraform.tfstate"), JSON.stringify(state)));

  test("reads a copy of the state of one cloud, only with allowed commands, and cleans up", async () => {
    const terraform = new FakeTerraform();
    await new TerraformDrift(terraform).find(input("aws", [tracked("aws_sqs_queue.orders")]), signal);
    expect(terraform.executions.map((e) => e.args[0])).toEqual(["init", "plan", "show"]);
    expect(terraform.executions[1]?.args).toContain("-refresh-only");
    expect(terraform.executions[1]?.args).toContain("-lock=false");
    expect(terraform.executions[1]?.state?.resources.map((r) => r.name)).toEqual(["orders"]);
    expect(terraform.executions[1]?.state?.outputs).toEqual({});
    expect(await readdir(join(dir, "deploy"))).toEqual(["terraform.tfstate"]);
  });

  test("a resource of a disabled API is missing and the rest is still compared", async () => {
    const terraform = new FakeTerraform();
    terraform.disabled = "google_redis_instance.cache";
    const found = await new TerraformDrift(terraform).find(input("gcp", [tracked("google_pubsub_topic.events"), tracked("google_redis_instance.cache")]), signal);
    expect(found).toEqual({ missing: ["google_redis_instance.cache"], differs: [] });
    expect(terraform.executions.map((e) => e.args[0])).toEqual(["init", "plan", "plan", "show"]);
  });

  test("runs nothing without tracked resources", async () => {
    const terraform = new FakeTerraform();
    await new TerraformDrift(terraform).find(input("aws", []), signal);
    expect(terraform.executions).toEqual([]);
  });

  test("the tracked resources come from the managed ones of the state", async () => {
    expect((await new TerraformTrackedState().read(dir)).map((r) => [r.address, r.ids])).toEqual([
      ["aws_sqs_queue.orders", ["orders-id", "orders"]],
      ["google_pubsub_topic.events", ["events-id", "events"]],
      ["google_redis_instance.cache", ["cache-id", "cache"]],
    ]);
  });
});

describe("AWS reader", () => {
  const place = { profile: "default", region: "us-east-1", account: "111111111111" };
  const arn = (name: string): string => `arn:aws:sqs:us-east-1:111111111111:${name}`;
  const check = (binary: string, account = place.account) =>
    new AwsReader(binary, noDrift).check(
      { projectId: PROJECT_ID, projectName: "Shop", folder: dir, place: { ...place, account }, tracked: [tracked("aws_sqs_queue.orders", [arn("orders")])], declared: [] },
      signal,
    );
  const script = `case "$*" in
  *get-caller-identity*) echo '{"account":"111111111111"}' ;;
  *get-resources*) echo '["${arn("orders")}","${arn("old")}","${arn("deleted")}"]' ;;
  *"--queue-name old "*) echo '{"exists":true}' ;;
  *"--queue-name deleted "*) echo "An error occurred (AWS.SimpleQueueService.NonExistentQueue) when calling" >&2; exit 254 ;;
  *) echo '[]' ;;
esac`;

  test("reports only what exists and is outside the state", async () => {
    expect((await check(await command("aws", script))).orphans).toEqual([{ type: "aws_sqs_queue", name: "old", id: arn("old") }]);
  });

  test("another account and a missing tool have their own code", async () => {
    await expect(check(await command("aws", script), "222222222222")).rejects.toMatchObject({ code: "wrong_account" });
    await expect(check(join(dir, "nothing"))).rejects.toMatchObject({ code: "tool_missing" });
  });
});

describe("Google Cloud reader", () => {
  const place = { project: "shop-dev", region: "us-central1" };
  const labels = { "managed-by": "bifrost", "bifrost-project-id": PROJECT_ID };
  const topic = (name: string, extra: object = {}) => ({ name: `projects/shop-dev/topics/${name}`, labels: { ...labels, ...extra } });
  const disabled = () => Response.json({ error: { details: [{ reason: "SERVICE_DISABLED" }] } }, { status: 403 });
  const readerWith = async (answer: (url: URL) => Response) =>
    new GoogleReader(await command("gcloud", "echo token"), new FakeGoogle(), noDrift, async (url) => answer(new URL(url)));
  const input = { projectId: PROJECT_ID, projectName: "Shop", place, tracked: [tracked("google_pubsub_topic.events", ["projects/shop-dev/topics/events"])], declared: [] };

  test("follows every page, and a disabled API has no resources", async () => {
    const reader = await readerWith((url) => {
      if (!url.pathname.endsWith("/topics")) return disabled();
      if (!url.searchParams.has("pageToken")) return Response.json({ topics: [topic("events")], nextPageToken: "2" });
      return Response.json({ topics: [topic("old"), topic("other", { "bifrost-project-id": "x" }), topic("copy", { "goog-managed-by": "cloudfunctions" })] });
    });
    const { orphans } = await reader.check({ ...input, folder: dir }, signal);
    expect(orphans).toEqual([{ type: "google_pubsub_topic", name: "old", id: "projects/shop-dev/topics/old" }]);
  });

  test("a refused read is access_denied and an odd status keeps only its number", async () => {
    const refused = await readerWith(() => Response.json({ error: {} }, { status: 403 }));
    await expect(refused.check({ ...input, folder: dir }, signal)).rejects.toMatchObject({ code: "access_denied" });
    const broken = await readerWith(() => Response.json({ error: { message: "secret" } }, { status: 500 }));
    await expect(broken.check({ ...input, folder: dir }, signal)).rejects.toMatchObject({ code: "check_failed", detail: { reason: "HTTP status 500" } });
  });
});
