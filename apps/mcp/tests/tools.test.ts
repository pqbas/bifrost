import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { BLOCK_KINDS, emptyDiagram, NOT_DEPLOYED_STACK, NOTHING_MISSING, UNKNOWN_MISSING, type DeployRun, type DeployStatusResponse, type MissingResource, type ProjectStack } from "@bifrost/shared";
import { createApp } from "../../server/src/main.js";
import { FakeUnitOfWork } from "../../server/tests/fakes.js";
import type { Fetch } from "../src/bifrost-client.js";
import { deployStatusText } from "../src/format.js";
import { createBifrostMcp } from "../src/server.js";

const config = { bifrostUrl: "http://bifrost.test/", webUrl: "http://web.test/" };

async function connect(fetchImpl: Fetch): Promise<Client> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createBifrostMcp(config, fetchImpl).connect(serverSide);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientSide);
  return client;
}

type Result = { text: string; isError: boolean };

async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<Result> {
  const result = await client.callTool({ name, arguments: args });
  const content = result.content as { type: string; text?: string }[];
  return { text: content.map((c) => c.text ?? "").join("\n"), isError: result.isError === true };
}

let client: Client;
let uow: FakeUnitOfWork;

beforeEach(async () => {
  uow = new FakeUnitOfWork();
  const app = createApp(uow, { log: false, projectsRoot: "/projects" });
  client = await connect((input, init) => Promise.resolve(app.request(input, init)));
});

afterEach(async () => {
  await client.close();
});

describe("bifrost MCP tools", () => {
  test("exposes design and read tools only, never deploy, destroy or GitHub writes", async () => {
    const names = (await client.listTools()).tools.map((t) => t.name).sort();
    expect(names).toEqual([
      "add_block",
      "apply_changes",
      "connect_blocks",
      "create_project",
      "disconnect_blocks",
      "get_catalog",
      "get_deploy_status",
      "get_diagram",
      "get_run_logs",
      "get_terraform",
      "layout_diagram",
      "list_projects",
      "list_templates",
      "remove_block",
      "request_deploy",
      "update_block",
    ]);
    for (const name of names) expect(name).not.toMatch(/apply_run|approve|destroy|publish|push|invite|start/);
  });

  test("the catalog names every block kind, its targets and its properties", async () => {
    const { text } = await call(client, "get_catalog");
    for (const kind of BLOCK_KINDS) expect(text).toContain(`- ${kind}:`);
    expect(text).toContain("apiGateway -> alb, lambda");
    expect(text).toContain("memoryMb (integer, 128..10240, default 512)");
    const connect = (await client.listTools()).tools.find((t) => t.name === "connect_blocks");
    expect(connect?.description).toContain("sqs -> lambda");
  });

  test("designs a project end to end and refuses a wire the canvas would refuse", async () => {
    const created = await call(client, "create_project", { name: "Orders" });
    expect(created.text).toContain('Project "Orders" created');
    expect(created.text).toContain("http://web.test/projects/");

    const drawn = await call(client, "apply_changes", {
      project: "Orders",
      changes: [
        { op: "addBlock", kind: "apiGateway", name: "Public API" },
        { op: "addBlock", kind: "lambda", name: "Create order", properties: { memoryMb: 1024 } },
        { op: "addBlock", kind: "sqs", name: "Order queue" },
        { op: "addBlock", kind: "lambda", name: "Process order" },
        { op: "addBlock", kind: "dynamodb", name: "Orders" },
        { op: "connect", from: "Public API", to: "Create order" },
        { op: "connect", from: "Create order", to: "Order queue", label: "enqueues" },
        { op: "connect", from: "Order queue", to: "Process order" },
        { op: "connect", from: "Process order", to: "Orders", label: "writes" },
      ],
    });
    expect(drawn.isError).toBe(false);
    expect(drawn.text).toContain("5 blocks, 4 connections");
    expect(drawn.text).toContain("Terraform has no warnings.");

    const refused = await call(client, "connect_blocks", { project: "Orders", from: "Orders", to: "Order queue" });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("DynamoDB doesn't call other services");

    const badProperty = await call(client, "update_block", { project: "Orders", block: "Order queue", properties: { batchSize: 0 } });
    expect(badProperty.isError).toBe(true);
    expect(badProperty.text).toContain("batchSize: Must be between 1 and 10000.");

    const hostileName = await call(client, "update_block", { project: "Orders", block: "Order queue", name: "x */\nimport('child_process')" });
    expect(hostileName.isError).toBe(true);
    expect(hostileName.text).toContain("line breaks");

    const props = await call(client, "update_block", { project: "Orders", block: "Order queue", properties: { maxReceiveCount: 3 } });
    expect(props.text).toContain('properties={"maxReceiveCount":3}');

    const terraform = await call(client, "get_terraform", { project: "Orders", file: "main.tf" });
    expect(terraform.text).toContain("--- main.tf ---");
    expect(terraform.text).toContain("aws_sqs_queue");

    const deploy = await call(client, "request_deploy", { project: "Orders" });
    expect(deploy.text).toContain("press Deploy");
  });

  test("the catalog says the cloud of each block", async () => {
    const { text } = await call(client, "get_catalog");
    const cloudOf = (kind: string): string | undefined => new RegExp(`- ${kind}:.*\\n  Cloud: (.*)\\.`).exec(text)?.[1];
    expect([cloudOf("lambda"), cloudOf("cloudRun"), cloudOf("externalService")]).toEqual(["AWS", "Google Cloud", "any cloud"]);
    expect(text).toContain("gcpApiGateway -> cloudRun, cloudFunctions");
  });

  test("designs in Google Cloud, lists every blocker and then names the target", async () => {
    await call(client, "create_project", { name: "Shop" });
    const drawn = await call(client, "apply_changes", {
      project: "Shop",
      changes: [
        { op: "addBlock", kind: "cloudRun", name: "Api" },
        { op: "addBlock", kind: "cloudLoadBalancing", name: "Front" },
        { op: "addBlock", kind: "cloudLoadBalancing", name: "Back" },
        { op: "connect", from: "Front", to: "Api" },
      ],
    });
    expect(drawn.isError).toBe(false);
    const blocked = await call(client, "request_deploy", { project: "Shop" });
    expect(blocked.text).toContain('"Front": add a domain');
    expect(blocked.text).toContain('"Back": add a domain');
    expect(blocked.text).not.toContain("ready to deploy");
    for (const block of ["Front", "Back"]) await call(client, "update_block", { project: "Shop", block, properties: { domain: `${block.toLowerCase()}.example.com` } });
    const ready = await call(client, "request_deploy", { project: "Shop" });
    expect(ready.text).toContain("press Deploy");
    expect(ready.text).toContain("- Google Cloud.");
    expect(ready.text).not.toContain("- AWS");

    await call(client, "add_block", { project: "Shop", kind: "lambda", name: "Fn" });
    const refused = await call(client, "connect_blocks", { project: "Shop", from: "Api", to: "Fn" });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("Blocks in different clouds can't be connected.");
  });

  test("a plan waiting for review is not a run in progress", () => {
    const run: DeployRun = {
      id: "r1",
      kind: "deploy",
      status: "review",
      steps: [{ id: "review", status: "waiting", startedAt: null, finishedAt: null }],
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      finishedAt: null,
      profile: "",
      region: "",
      account: "",
      arn: "",
      clouds: ["gcp"],
      gcp: { account: "ana@example.com", project: "shop-dev", region: "us-central1" },
      plan: null,
      diagnostics: [],
      outputs: [],
      error: null,
      cancelRequested: false,
      adoption: { status: "waiting", message: "Bifrost will adopt 1 resource.", resources: [] },
    };
    const text = deployStatusText(
      {
      settings: { profile: "default", region: "us-east-1", reviewPlan: true, gcp: { project: "shop-dev", region: "us-central1" } },
      run,
      deployment: null,
      targets: { deploy: ["gcp"], destroy: [] },
      busy: false,
      simulated: true,
      sync: {
        state: null,
        checking: true,
        checkedAt: null,
        clouds: [{ cloud: "gcp", checkedAt: null, attemptedAt: "2026-07-25T10:00:00.000Z", error: { code: "login_required", message: "Sign in." } }],
        blocks: [{ nodeId: "n1", state: null, resources: [] }],
        others: [{ address: "google_pubsub_topic.old", type: "google_pubsub_topic", cloud: "gcp", issue: "partial" }],
      },
      stack: NOT_DEPLOYED_STACK,
      },
      { ...emptyDiagram(), nodes: [{ id: "n1", kind: "cloudRun", name: "Web", position: { x: 0, y: 0 } }] },
    );
    for (const line of [
      "Cloud state: Could not be checked.",
      "Last successful check: never.",
      "A check is in progress.",
      "Sign in.",
      "Adoption: Bifrost will adopt 1 resource.",
      "- Web (n1): Could not be checked",
      "- google_pubsub_topic.old: With differences",
    ])
      expect(text.split("\n")).toContain(line);
    expect(text).toContain("No run in progress.\nProject state: Not deployed.\nLast deploy is waiting for approval.\nRecorded resources: 0.\n");
    expect(text).toContain("Run r1 (deploy): review");
  });

  test("unknown projects and blocks get a clear message", async () => {
    expect((await call(client, "get_diagram", { project: "Nothing" })).text).toContain("There are no projects yet");
    await call(client, "create_project", { name: "One" });
    const missing = await call(client, "remove_block", { project: "One", block: "Ghost" });
    expect(missing.isError).toBe(true);
    expect(missing.text).toContain('"Ghost"');
  });
});

describe("when Bifrost is not running", () => {
  test("every tool says to run bun run dev", async () => {
    const offline = await connect(() => Promise.reject(new TypeError("fetch failed")));
    const result = await call(offline, "list_projects");
    expect(result.isError).toBe(true);
    expect(result.text).toContain("bun run dev");
    await offline.close();
  });
});

describe("project state in get_deploy_status", () => {
  const queue: MissingResource = { address: "aws_sqs_queue.orders", type: "aws_sqs_queue", action: "create", blocks: [{ nodeId: "n1", name: "orders" }, { nodeId: "n2", name: "worker" }] };
  const partial = (overrides: Partial<ProjectStack> = {}): ProjectStack => ({
    state: "partially_deployed",
    resources: 5,
    run: { id: "r1", kind: "deploy", status: "failed" },
    missing: { ...NOTHING_MISSING, resources: [queue] },
    ...overrides,
  });
  const textOf = (stack: ProjectStack): string => {
    const status: DeployStatusResponse = {
      settings: { profile: "default", region: "us-east-1", reviewPlan: false, gcp: null },
      run: null,
      deployment: { account: "1", region: "us-east-1", profile: "default", gcp: null, updatedAt: "2026-01-01T00:00:00.000Z", resources: [], outputs: [] },
      targets: { deploy: ["aws"], destroy: [] },
      busy: false,
      simulated: false,
      sync: { state: null, checking: false, checkedAt: null, clouds: [], blocks: [], others: [] },
      stack,
    };
    return deployStatusText(status, emptyDiagram());
  };

  test("the reason and every missing item follow the state, with the recorded resources after them", () => {
    expect(textOf(partial())).toContain(
      [
        "No run in progress.",
        "Project state: Partially deployed.",
        "The last deploy that touched the cloud failed before finishing.",
        "Missing:",
        "- aws_sqs_queue.orders (orders, n1; worker, n2): not created",
        "Recorded resources: 5 in AWS us-east-1, updated 2026-01-01T00:00:00.000Z.",
      ].join("\n"),
    );
  });

  test("a destroy lists what is left to delete", () => {
    const text = textOf(partial({ run: { id: "r1", kind: "destroy", status: "failed" }, missing: { ...NOTHING_MISSING, resources: [{ ...queue, action: "delete", blocks: [] }] } }));
    expect(text).toContain("The last destroy that touched the cloud failed before finishing.\nLeft to delete:\n- aws_sqs_queue.orders: not deleted\n");
  });

  test("records that can't tell what is missing say so", () => {
    expect(textOf(partial({ run: null, missing: UNKNOWN_MISSING }))).toContain("Partially deployed.\nMissing:\n- Bifrost can't tell what is missing from its records.\n");
  });
});
