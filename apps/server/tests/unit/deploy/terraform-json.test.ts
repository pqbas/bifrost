import { describe, expect, test } from "bun:test";
import { blockDeployMarks, type DeployRun, type TerraformFile } from "@bifrost/shared";
import { gcloudEnv } from "../../../src/features/deploy/google/adapters/gcloud-cli.js";
import { terraformEnv } from "../../../src/features/deploy/adapters/process-env.js";
import { terraformArgs } from "../../../src/features/deploy/adapters/terraform-cli.js";
import { configKeyOf, indexAddresses, ownerOf } from "../../../src/features/deploy/domain/addresses.js";
import { actionOf, parseUiLine, summarizePlan, summarizeState } from "../../../src/features/deploy/domain/terraform-json.js";

const files: TerraformFile[] = [
  {
    name: "main.tf",
    content: ['resource "aws_sqs_queue" "orders" {', "}", "", 'data "aws_iam_policy_document" "orders" {', "}", "", 'module "vpc" {', "}"].join("\n"),
    ranges: [
      { start: 1, end: 5, nodeIds: ["queue"], edgeIds: [] },
      { start: 7, end: 8, nodeIds: ["net"], edgeIds: [] },
    ],
  },
  {
    name: "wiring.tf",
    content: ['resource "aws_lambda_event_source_mapping" "orders_to_worker" {', "}"].join("\n"),
    ranges: [{ start: 1, end: 2, nodeIds: ["queue", "worker"], edgeIds: ["e1"] }],
  },
  { name: "outputs.tf", content: 'output "orders_url" {\n}\n', ranges: [{ start: 1, end: 2, nodeIds: ["queue"], edgeIds: [] }] },
  { name: "versions.tf", content: 'resource "random_id" "suffix" {\n}\n', ranges: [] },
];

describe("address mapping", () => {
  const index = indexAddresses(files);

  test("config keys ignore indexes and module internals", () => {
    expect(configKeyOf("aws_sqs_queue.orders")).toBe("aws_sqs_queue.orders");
    expect(configKeyOf('aws_sqs_queue.orders["a.b"]')).toBe("aws_sqs_queue.orders");
    expect(configKeyOf("aws_sqs_queue.orders[0]")).toBe("aws_sqs_queue.orders");
    expect(configKeyOf("data.aws_iam_policy_document.orders")).toBe("data.aws_iam_policy_document.orders");
    expect(configKeyOf("module.vpc.aws_subnet.a[1]")).toBe("module.vpc");
    expect(configKeyOf('module.vpc["x"].aws_subnet.a')).toBe("module.vpc");
  });

  test("resources map to the blocks and wires of the range that declares them", () => {
    expect(ownerOf(index, "aws_sqs_queue.orders[0]")).toEqual({ nodeIds: ["queue"], edgeIds: [] });
    expect(ownerOf(index, "module.vpc.aws_subnet.a")).toEqual({ nodeIds: ["net"], edgeIds: [] });
    expect(ownerOf(index, "aws_lambda_event_source_mapping.orders_to_worker")).toEqual({ nodeIds: ["queue", "worker"], edgeIds: ["e1"] });
    expect(ownerOf(index, "random_id.suffix")).toEqual({ nodeIds: [], edgeIds: [] });
    expect(ownerOf(index, "aws_unknown.thing")).toEqual({ nodeIds: [], edgeIds: [] });
  });

  test("a plan is summarized with terraform's counts and skips reads and no-ops", () => {
    const plan = {
      resource_changes: [
        { address: "aws_sqs_queue.orders", mode: "managed", type: "aws_sqs_queue", change: { actions: ["create"] } },
        { address: "aws_lambda_event_source_mapping.orders_to_worker", mode: "managed", type: "x", change: { actions: ["delete", "create"] } },
        { address: "module.vpc.aws_subnet.a", mode: "managed", type: "aws_subnet", change: { actions: ["update"] } },
        { address: "random_id.suffix", mode: "managed", type: "random_id", change: { actions: ["delete"] } },
        { address: "data.aws_iam_policy_document.orders", mode: "data", type: "y", change: { actions: ["read"] } },
        { address: "aws_s3_bucket.same", mode: "managed", type: "aws_s3_bucket", change: { actions: ["no-op"] } },
      ],
    };
    const summary = summarizePlan(plan, index);
    expect([summary.add, summary.change, summary.destroy]).toEqual([2, 1, 2]);
    expect(summary.resources.map((r) => r.action)).toEqual(["create", "replace", "update", "delete"]);
    expect(summary.resources[0]?.nodeIds).toEqual(["queue"]);
    expect(summarizePlan({}, index).resources).toEqual([]);
    expect(actionOf(["create", "delete"])).toBe("replace");
    expect(actionOf(["read"])).toBeNull();
  });

  test("the state lists managed resources and hides sensitive outputs", () => {
    const state = {
      values: {
        outputs: { orders_url: { value: "https://x", sensitive: false }, secret: { value: "hunter2", sensitive: true }, list: { value: [1, 2] } },
        root_module: {
          resources: [{ address: "aws_sqs_queue.orders", mode: "managed", type: "aws_sqs_queue" }, { address: "data.aws_iam_policy_document.orders", mode: "data" }],
          child_modules: [{ resources: [{ address: "module.vpc.aws_subnet.a", mode: "managed", type: "aws_subnet" }] }],
        },
      },
    };
    const { resources, outputs } = summarizeState(state, index);
    expect(resources.map((r) => r.address)).toEqual(["aws_sqs_queue.orders", "module.vpc.aws_subnet.a"]);
    expect(resources[1]?.nodeIds).toEqual(["net"]);
    expect(outputs).toEqual([
      { name: "orders_url", value: "https://x", sensitive: false, nodeIds: ["queue"] },
      { name: "secret", value: "", sensitive: true, nodeIds: [] },
      { name: "list", value: "[1,2]", sensitive: false, nodeIds: [] },
    ]);
    expect(summarizeState({}, index)).toEqual({ resources: [], outputs: [] });
  });
});

describe("terraform UI lines", () => {
  test("hooks, diagnostics and plain text", () => {
    const raw = JSON.stringify({ "@message": "aws_sqs_queue.orders: Creating...", type: "apply_start", hook: { resource: { addr: "aws_sqs_queue.orders" } } });
    expect(parseUiLine(raw)).toEqual({ message: "aws_sqs_queue.orders: Creating...", level: "info", raw, event: { kind: "start", address: "aws_sqs_queue.orders" } });
    expect(parseUiLine(JSON.stringify({ "@message": "a.b: Creation complete after 2s", type: "apply_complete", hook: { resource: { addr: "a.b" } } })).level).toBe("ok");
    expect(parseUiLine(JSON.stringify({ "@message": "a.b: Still creating... [1m10s elapsed]", type: "apply_progress" })).message).toBe("a.b: Still creating... [1m10s elapsed]");
    expect(parseUiLine(JSON.stringify({ type: "apply_errored", hook: { resource: { addr: "a.b" } } })).event).toEqual({ kind: "errored", address: "a.b" });
    const diag = parseUiLine(JSON.stringify({ "@message": "Error: boom", type: "diagnostic", diagnostic: { severity: "error", summary: "boom", detail: "why" } }));
    expect(diag.message).toBe("Error: boom\nwhy");
    expect(diag.level).toBe("error");
    expect(diag.event).toEqual({ kind: "diagnostic", diagnostic: { severity: "error", summary: "boom", detail: "why", address: null } });
    expect(parseUiLine("Initializing the backend...")).toEqual({ message: "Initializing the backend...", level: "info", raw: null, event: { kind: "none" } });
    expect(parseUiLine("│ Error: Unsupported argument").level).toBe("error");
    expect(parseUiLine("Success! The configuration is valid.").level).toBe("ok");
    expect(parseUiLine("{not json").event).toEqual({ kind: "none" });
  });
});

describe("terraform process", () => {
  test("apply only runs a saved plan file and destroy is a plan flag", () => {
    expect(terraformArgs({ op: "apply", planFile: "plan.tfplan" })).toEqual(["apply", "-input=false", "-no-color", "-json", "plan.tfplan"]);
    expect(terraformArgs({ op: "plan", destroy: true, planFile: "p" })).toContain("-destroy");
    expect(terraformArgs({ op: "plan", destroy: false, planFile: "p" })).not.toContain("-destroy");
    expect(terraformArgs({ op: "init" })).not.toContain("-upgrade");
    expect(terraformArgs({ op: "validate" })).toEqual(["validate", "-no-color"]);
  });

  test("the environment uses only the project's profile and region", () => {
    const env = terraformEnv(
      { PATH: "/bin", HOME: "/home/u", AWS_ACCESS_KEY_ID: "AKIA", AWS_SECRET_ACCESS_KEY: "s", AWS_SESSION_TOKEN: "t", AWS_PROFILE: "other", TF_CLI_ARGS: "-auto-approve" },
      { aws: { profile: "sandbox", region: "eu-west-1" }, gcp: null },
      "/cache",
    );
    expect(env.AWS_ACCESS_KEY_ID).toBeUndefined();
    expect(env.AWS_SECRET_ACCESS_KEY).toBeUndefined();
    expect(env.AWS_SESSION_TOKEN).toBeUndefined();
    expect(env.TF_CLI_ARGS).toBeUndefined();
    expect(env).toMatchObject({ PATH: "/bin", AWS_PROFILE: "sandbox", AWS_REGION: "eu-west-1", TF_VAR_aws_region: "eu-west-1", TF_PLUGIN_CACHE_DIR: "/cache", TF_PLUGIN_CACHE_MAY_BREAK_DEPENDENCY_LOCK_FILE: "true", TF_INPUT: "0" });
  });
});

describe("Google variables of a process", () => {
  const base = {
    PATH: "/bin",
    GOOGLE_APPLICATION_CREDENTIALS: "/other.json",
    GOOGLE_CLOUD_PROJECT: "other",
    GOOGLE_OAUTH_ACCESS_TOKEN: "t",
    CLOUDSDK_AUTH_ACCESS_TOKEN: "t",
    CLOUDSDK_CORE_PROJECT: "other",
    AWS_PROFILE: "other",
    TF_VAR_gcp_project: "other",
  };
  const gcp = { project: "shop-dev", region: "us-central1" };

  test("only the targets of the run reach Terraform", () => {
    const google = terraformEnv(base, { aws: null, gcp }, "/cache");
    expect(google).toMatchObject({ PATH: "/bin", TF_VAR_gcp_project: "shop-dev", TF_VAR_gcp_region: "us-central1" });
    expect(Object.keys(google).filter((k) => /^(AWS_|GOOGLE_|CLOUDSDK_|TF_VAR_aws)/.test(k))).toEqual([]);
    const aws = terraformEnv(base, { aws: { profile: "sandbox", region: "eu-west-1" }, gcp: null }, "/cache");
    expect(Object.keys(aws).filter((k) => /^(GOOGLE_|CLOUDSDK_|TF_VAR_gcp)/.test(k))).toEqual([]);
  });

  test("Terraform uses the login of the same gcloud folder", () => {
    expect(terraformEnv({ ...base, CLOUDSDK_CONFIG: "/cfg" }, { aws: null, gcp }, "/cache").GOOGLE_APPLICATION_CREDENTIALS).toBe("/cfg/application_default_credentials.json");
  });

  test("gcloud gets only the token of this process", () => {
    expect(gcloudEnv(base)).toEqual({ PATH: "/bin", CLOUDSDK_CORE_DISABLE_PROMPTS: "1" });
    expect(gcloudEnv(base, "mine").CLOUDSDK_AUTH_ACCESS_TOKEN).toBe("mine");
  });
});

describe("plan that imports", () => {
  const planOf = (...actions: string[]) => summarizePlan({ resource_changes: [{ address: "aws_iam_role.a", mode: "managed", type: "aws_iam_role", change: { actions, importing: { id: "a" } } }] }, {});

  test("importing with or without an update adopts", () => {
    for (const action of ["no-op", "update"]) expect(planOf(action)).toMatchObject({ add: 0, change: 0, destroy: 0, adopt: 1, resources: [{ action: "adopt" }] });
  });

  test("importing to replace is still a replacement", () => {
    const plan = planOf("delete", "create");
    expect(plan.resources[0]?.action).toBe("replace");
    expect(plan).not.toHaveProperty("adopt");
  });
});

describe("block marks", () => {
  const run = (statuses: Array<"pending" | "running" | "done" | "failed" | null>): DeployRun => ({
    id: "r",
    kind: "deploy",
    status: "running",
    steps: [],
    createdAt: "",
    updatedAt: "",
    finishedAt: null,
    outputs: [],
    profile: "default",
    region: "us-east-1",
    account: "1",
    arn: "",
    clouds: ["aws"],
    gcp: null,
    diagnostics: [],
    error: null,
    cancelRequested: false,
    adoption: null,
    plan: {
      add: 2,
      change: 0,
      destroy: 0,
      resources: [
        { address: "a.x", type: "a", action: "create", nodeIds: ["n1"], edgeIds: [], status: statuses[0] ?? null },
        { address: "a.y", type: "a", action: "replace", nodeIds: ["n1", "n2"], edgeIds: ["e"], status: statuses[1] ?? null },
      ],
    },
  });

  test("a plan marks blocks with their strongest change", () => {
    const marks = blockDeployMarks(run([null, null]));
    expect(marks.get("n1")).toEqual({ phase: "plan", action: "replace" });
    expect(marks.get("e")).toEqual({ phase: "plan", action: "replace" });
    expect(marks.has("n3")).toBe(false);
  });

  test("an apply marks blocks with their most urgent status", () => {
    expect(blockDeployMarks(run(["done", "running"])).get("n1")).toEqual({ phase: "apply", status: "running", kind: "deploy" });
    expect(blockDeployMarks(run(["failed", "running"])).get("n1")).toEqual({ phase: "apply", status: "failed", kind: "deploy" });
    expect(blockDeployMarks(run(["done", "done"])).get("n2")).toEqual({ phase: "apply", status: "done", kind: "deploy" });
    expect(blockDeployMarks(null).size).toBe(0);
  });
});
