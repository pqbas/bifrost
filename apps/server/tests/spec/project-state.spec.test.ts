import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { API, API_TOKEN_HEADER, DEPLOY_API, SERVICE_KEYS_API, type Diagram } from "@bifrost/shared";
import { edge, emptyWorkspace, node } from "../fixtures.js";

const ACCOUNT = "123456789012";
const TIMEOUT = 60_000;

interface Run {
  id: string;
  status: string;
  plan?: { resources: { address: string; status?: string | null }[] } | null;
}
interface Status {
  run: Run | null;
  busy: boolean;
  stack?: { state: string; resources: number; run: unknown; missing: unknown };
}
interface Listed {
  id: string;
  cloud?: { resources?: number } | null;
  stack?: Status["stack"];
}
interface Project {
  id: string;
  folder: string;
  planned: string[];
  queue: string;
}

let root = "";
let cloudFile = "";
let base = "";
let token = "";
let env: Record<string, string> = {};
let child: Bun.Subprocess;

async function until<T>(what: string, attempt: () => Promise<T | null>): Promise<T> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const value = await attempt();
    if (value !== null) return value;
    await Bun.sleep(20);
  }
  throw new Error(`timed out waiting for ${what}`);
}

async function startServer(): Promise<void> {
  const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  const { port } = probe;
  await probe.stop(true);
  env = { ...env, BIFROST_PORT: String(port), BIFROST_URL: `http://127.0.0.1:${port}` };
  await rm(env.BIFROST_TOKEN_FILE!, { force: true });
  child = Bun.spawn([process.execPath, resolve(import.meta.dir, "../../src/main.ts")], { cwd: root, env, stdout: "ignore", stderr: "inherit" });
  base = `http://127.0.0.1:${port}`;
  await until("the server", async () => {
    token = (await Bun.file(env.BIFROST_TOKEN_FILE!).text().catch(() => "")).trim();
    if (!token) return null;
    const health = await fetch(`${base}${API.health}`, { headers: { [API_TOKEN_HEADER]: token } }).catch(() => null);
    return health?.ok ? true : null;
  });
}

async function stopServer(): Promise<void> {
  child?.kill("SIGKILL");
  await child?.exited;
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "bifrost-state-"));
  cloudFile = join(root, "cloud.json");
  env = {
    PATH: process.env.PATH ?? "",
    HOME: root,
    BIFROST_PROJECTS_DIR: join(root, "projects"),
    BIFROST_DATA_DIR: join(root, "data"),
    BIFROST_APP_SUPPORT_DIR: join(root, "support"),
    BIFROST_TOKEN_FILE: join(root, "api.token"),
    BIFROST_SIMULATED_GITHUB: "1",
    BIFROST_SIMULATED_GITHUB_DIR: join(root, "github"),
    BIFROST_SIMULATED_CLOUD: "1",
    BIFROST_SIMULATED_CLOUD_FILE: cloudFile,
    BIFROST_SIMULATED_KEYS_FAIL: "aws",
  };
  await startServer();
}, TIMEOUT);

afterAll(async () => {
  await stopServer();
  await rm(root, { recursive: true, force: true });
});

async function call<T = unknown>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { [API_TOKEN_HEADER]: token, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text}`);
  return (text ? JSON.parse(text) : null) as T;
}

async function switches(values: Record<string, unknown> = {}): Promise<void> {
  const cloud = JSON.parse(await readFile(cloudFile, "utf8").catch(() => "{}")) as { projects?: unknown };
  await writeFile(cloudFile, JSON.stringify({ projects: cloud.projects ?? {}, ...values }));
}

const statusOf = (p: Project): Promise<Status> => call(DEPLOY_API.status(p.id));
const stopped = (p: Project) =>
  until("the run to stop", async () => {
    const status = await statusOf(p);
    return status.run?.status === "running" || status.busy ? null : status;
  });

async function listed(p: Project): Promise<{ stack: Listed["stack"]; cloudResources: number | undefined }> {
  const res = await call<Listed[] | { projects: Listed[] }>(API.projects);
  const found = (Array.isArray(res) ? res : res.projects).find((x) => x.id === p.id);
  return { stack: found?.stack, cloudResources: found?.cloud?.resources };
}

const start = (p: Project, kind: "deploy" | "destroy" = "deploy") =>
  call(DEPLOY_API.start(p.id), "POST", { kind, account: ACCOUNT, ...(kind === "destroy" ? { confirm: "destroy" } : {}) });

async function run(p: Project, values: Record<string, unknown> = {}, kind: "deploy" | "destroy" = "deploy") {
  await switches(values);
  await start(p, kind);
  return (await stopped(p)) as Status & { run: Run };
}

const settings = (id: string, reviewPlan: boolean) => call(DEPLOY_API.settings(id), "PUT", { profile: "default", region: "us-east-1", reviewPlan, gcp: null });

/** A project that never touched the cloud, with the addresses its first plan would create. */
async function project(name: string, nodes?: Diagram["nodes"], edges: Diagram["edges"] = []): Promise<Project> {
  await switches();
  const created = await call<{ id: string; folder: string }>(API.projects, "POST", { name });
  const blocks = nodes ?? [node("queue", "sqs", "orders"), node("fn", "lambda", "worker")];
  await call(API.diagram(created.id), "PUT", { ...emptyWorkspace(), nodes: blocks, edges });
  if (blocks.some((n) => n.kind === "externalService")) await call(SERVICE_KEYS_API.key(created.id, "ai"), "PUT", { service: "openai", value: "sk-test-not-real" });
  await settings(created.id, true);
  const p: Project = { ...created, planned: [], queue: "" };
  await start(p);
  const first = (await until("the first plan", async () => {
    const status = await statusOf(p);
    return status.run && status.run.status !== "running" ? status : null;
  })) as Status & { run: Run };
  p.planned = first.run.plan?.resources.map((r) => r.address) ?? [];
  p.queue = p.planned.find((a) => a === "aws_sqs_queue.orders") ?? "";
  await call(DEPLOY_API.discard(p.id, first.run.id), "POST", {});
  await stopped(p);
  await settings(p.id, false);
  return p;
}

const nothingMissing = { known: true, resources: [], steps: [] };
const queueMissing = (p: Project, action: "create" | "delete") => ({
  known: true,
  resources: [{ address: p.queue, type: "aws_sqs_queue", action, blocks: [{ nodeId: "queue", name: "orders" }] }],
  steps: [],
});
const partialAfterFailedCreate = (p: Project, runId: string) => ({
  state: "partially_deployed",
  resources: p.planned.length - 1,
  run: { id: runId, kind: "deploy", status: "failed" },
  missing: queueMissing(p, "create"),
});

/** Calls get_deploy_status through the real MCP server over stdio and returns its text lines. */
async function mcpStatus(p: Project): Promise<string[]> {
  const mcp = Bun.spawn([process.execPath, resolve(import.meta.dir, "../../../mcp/src/main.ts")], { cwd: root, env, stdin: "pipe", stdout: "pipe", stderr: "inherit" });
  const send = (message: object) => {
    mcp.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
    mcp.stdin.flush();
  };
  const timer = setTimeout(() => mcp.kill("SIGKILL"), 15_000);
  try {
    send({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "spec", version: "1.0.0" } } });
    send({ method: "notifications/initialized" });
    send({ id: 2, method: "tools/call", params: { name: "get_deploy_status", arguments: { project: p.id } } });
    const decoder = new TextDecoder();
    let buffer = "";
    for await (const chunk of mcp.stdout) {
      buffer += decoder.decode(chunk, { stream: true });
      for (const line of buffer.split("\n").slice(0, -1)) {
        const message = JSON.parse(line) as { id?: number; result?: { content: { text: string }[] } };
        if (message.id === 2) return (message.result?.content.map((c) => c.text).join("\n") ?? line).split("\n");
      }
    }
    throw new Error("the MCP server closed without answering get_deploy_status");
  } finally {
    clearTimeout(timer);
    mcp.kill();
  }
}

const stateLines = (lines: string[], count: number): string[] => {
  const from = lines.findIndex((l) => l.startsWith("Project state:"));
  return from < 0 ? lines : lines.slice(from, from + count);
};

test(
  'a deploy that fails on one SQS queue gives stack.state "partially_deployed" with that queue and its block as the only missing "create", identical in the deploy status and the project list',
  async () => {
    const p = await project("Partial api");
    const after = await run(p, { failCreate: [p.queue] });
    const expected = partialAfterFailedCreate(p, after.run.id);
    expect({ stack: after.stack }).toEqual({ stack: expected });
    expect(await listed(p)).toEqual({ stack: expected, cloudResources: expected.resources });
  },
  TIMEOUT,
);

test(
  'after a deploy that fails on one queue, get_deploy_status has the lines "Project state: Partially deployed.", the failed reason, "Missing:", "- {address} (orders, queue): not created", "Last deploy failed." and "Recorded resources: {n}"',
  async () => {
    const p = await project("Partial mcp");
    await run(p, { failCreate: [p.queue] });
    const lines = await mcpStatus(p);
    expect({ stateLines: stateLines(lines, 5) }).toEqual({
      stateLines: [
        "Project state: Partially deployed.",
        "The last deploy that touched the cloud failed before finishing.",
        "Missing:",
        `- ${p.queue} (orders, queue): not created`,
        "Last deploy failed.",
      ],
    });
    const recorded = `Recorded resources: ${p.planned.length - 1}`;
    expect({ recorded: lines.find((l) => l.startsWith("Recorded resources:"))?.slice(0, recorded.length), deployedLine: lines.some((l) => l.startsWith("Deployed: ")) }).toEqual({
      recorded,
      deployedLine: false,
    });
  },
  TIMEOUT,
);

test(
  'a run that fails in the plan keeps stack unchanged (partial stays partial with the same missing queue, deployed stays "deployed"), and a successful redeploy gives "deployed" with nothing missing in status, list and MCP',
  async () => {
    const p = await project("Plan failure");
    const partial = await run(p, { failCreate: [p.queue] });
    const planFailed = await run(p, { failPlan: true });
    expect({ lastRun: planFailed.run.status, stack: planFailed.stack }).toEqual({ lastRun: "failed", stack: partialAfterFailedCreate(p, partial.run.id) });

    const fixed = await run(p);
    const deployed = { state: "deployed", resources: p.planned.length, run: { id: fixed.run.id, kind: "deploy", status: "succeeded" }, missing: nothingMissing };
    expect({ status: fixed.stack, list: (await listed(p)).stack }).toEqual({ status: deployed, list: deployed });
    expect({ mcp: stateLines(await mcpStatus(p), 1) }).toEqual({ mcp: ["Project state: Deployed."] });

    const failedAgain = await run(p, { failPlan: true });
    expect({ lastRun: failedAgain.run.status, stack: failedAgain.stack }).toEqual({ lastRun: "failed", stack: deployed });
  },
  TIMEOUT,
);

test(
  'a first deploy that creates nothing is "not_deployed" with 0 resources and its failed run in stack.run, and get_deploy_status still says "Last deploy failed."',
  async () => {
    const p = await project("Nothing created");
    const after = await run(p, { failCreate: p.planned });
    const expected = { state: "not_deployed", resources: 0, run: { id: after.run.id, kind: "deploy", status: "failed" }, missing: nothingMissing };
    expect({ status: after.stack, list: (await listed(p)).stack }).toEqual({ status: expected, list: expected });
    expect({ mcp: stateLines(await mcpStatus(p), 2) }).toEqual({ mcp: ["Project state: Not deployed.", "Last deploy failed."] });
  },
  TIMEOUT,
);

test(
  'a deploy is "in_progress" while it runs and, cancelled after creating some resources, is "partially_deployed" with run.status "cancelled" and MCP says it "was cancelled before finishing"',
  async () => {
    const p = await project("Cancelled");
    await switches({ waitCreate: [p.queue] });
    await start(p);
    const running = await until("the queue to be the only running resource", async () => {
      const status = await statusOf(p);
      const entries = status.run?.plan?.resources ?? [];
      const ready = entries.length > 0 && entries.every((r) => r.status === (r.address === p.queue ? "running" : "done"));
      return ready || status.run?.status !== "running" ? status : null;
    });
    expect({ whileRunning: running.stack?.state, listWhileRunning: (await listed(p)).stack?.state }).toEqual({ whileRunning: "in_progress", listWhileRunning: "in_progress" });

    await call(DEPLOY_API.cancel(p.id, running.run!.id), "POST", {});
    const after = await stopped(p);
    expect({ stack: after.stack }).toEqual({
      stack: { ...partialAfterFailedCreate(p, running.run!.id), run: { id: running.run!.id, kind: "deploy", status: "cancelled" } },
    });
    expect({ mcp: stateLines(await mcpStatus(p), 2) }).toEqual({
      mcp: ["Project state: Partially deployed.", "The last deploy that touched the cloud was cancelled before finishing."],
    });
  },
  TIMEOUT,
);

test(
  'a deploy that creates every resource but fails storing keys is "partially_deployed" with missing.steps ["keys"], no missing resources, and MCP says "- Store API keys: not finished"',
  async () => {
    const p = await project("Keys step", [node("fn", "lambda", "chat"), node("ai", "externalService")], [edge("fn", "ai")]);
    const after = await run(p);
    expect({ stack: after.stack }).toEqual({
      stack: {
        state: "partially_deployed",
        resources: p.planned.length,
        run: { id: after.run.id, kind: "deploy", status: "failed" },
        missing: { known: true, resources: [], steps: ["keys"] },
      },
    });
    expect({ mcp: stateLines(await mcpStatus(p), 4) }).toEqual({
      mcp: ["Project state: Partially deployed.", "The last deploy that touched the cloud failed before finishing.", "Missing:", "- Store API keys: not finished"],
    });
  },
  TIMEOUT,
);

test(
  'a destroy that fails on the queue is "partially_deployed" with 1 resource left to "delete" and MCP says "Left to delete:" without saying a deploy failed; a complete destroy is "not_deployed"',
  async () => {
    const p = await project("Half destroy");
    await run(p);
    const half = await run(p, { failDelete: [p.queue] }, "destroy");
    expect({ stack: half.stack }).toEqual({
      stack: { state: "partially_deployed", resources: 1, run: { id: half.run.id, kind: "destroy", status: "failed" }, missing: queueMissing(p, "delete") },
    });
    const lines = await mcpStatus(p);
    expect({ mcp: stateLines(lines, 5), saysDeployFailed: lines.some((l) => /deploy (that touched the cloud )?failed/i.test(l)) }).toEqual({
      mcp: [
        "Project state: Partially deployed.",
        "The last destroy that touched the cloud failed before finishing.",
        "Left to delete:",
        `- ${p.queue} (orders, queue): not deleted`,
        "Last destroy failed.",
      ],
      saysDeployFailed: false,
    });

    const gone = await run(p, {}, "destroy");
    expect({ stack: gone.stack }).toEqual({
      stack: { state: "not_deployed", resources: 0, run: { id: gone.run.id, kind: "destroy", status: "succeeded" }, missing: nothingMissing },
    });
  },
  TIMEOUT,
);

test(
  'after a restart, a partial deploy saved without "steps" by an older version is "partially_deployed" in the project list, before opening it, with the same missing queue',
  async () => {
    const p = await project("Older partial");
    const partial = await run(p, { failCreate: [p.queue] });
    await stopServer();
    const file = join(p.folder, "deploy", "runs", partial.run.id, "run.json");
    const saved = JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;
    delete saved.steps;
    await writeFile(file, JSON.stringify(saved));
    await startServer();

    const expected = partialAfterFailedCreate(p, partial.run.id);
    expect(await listed(p)).toEqual({ stack: expected, cloudResources: expected.resources });
  },
  TIMEOUT,
);
