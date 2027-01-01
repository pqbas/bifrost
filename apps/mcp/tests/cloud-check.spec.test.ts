import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { API_TOKEN_HEADER, DEPLOY_API } from "@bifrost/shared";
import { createBifrostMcp } from "../src/server.js";

const MAIN = resolve(import.meta.dir, "../../server/src/main.ts");
const AWS_ACCOUNT = "123456789012";
const GCP = { project: "sandbox-project", region: "us-central1" };
const CONFIRMED = { account: "simulated@example.com", ...GCP };
const GCP_LOGIN = "You are not signed in to Google Cloud or the session expired. Sign in and check again.";
const TIMEOUT = 60_000;

type Json = any;

let root = "";
let url = "";
let token = "";
let cloudFile = "";
let proc: Bun.Subprocess | null = null;

const send = (input: string | URL | Request, init: RequestInit = {}) => {
  const headers = new Headers(init.headers);
  headers.set(API_TOKEN_HEADER, token);
  return fetch(input, { ...init, headers });
};

async function call(path: string, body?: unknown, method = body === undefined ? "GET" : "POST"): Promise<{ status: number; body: Json }> {
  const res = await send(url + path, body === undefined ? { method } : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text.startsWith("{") ? JSON.parse(text) : text };
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "bifrost-check-"));
  cloudFile = join(root, "cloud.json");
  await mkdir(join(root, "home"));
  const probe = Bun.serve({ port: 0, fetch: () => new Response() });
  const port = probe.port;
  await probe.stop(true);
  proc = Bun.spawn([process.execPath, MAIN], {
    env: {
      PATH: process.env.PATH ?? "",
      HOME: join(root, "home"),
      BIFROST_PORT: String(port),
      BIFROST_APP_SUPPORT_DIR: join(root, "support"),
      BIFROST_PROJECTS_DIR: join(root, "projects"),
      BIFROST_DATA_DIR: join(root, "data"),
      BIFROST_SIMULATED_CLOUD: "1",
      BIFROST_SIMULATED_GITHUB: "1",
      BIFROST_SIMULATED_GITHUB_DIR: join(root, "github"),
      BIFROST_SIMULATED_GCLOUD_FILE: join(root, "gcloud-state"),
      BIFROST_SIMULATED_CLOUD_FILE: cloudFile,
      BIFROST_CLOUD_CHECK_SECONDS: "86400",
    },
    stdout: "ignore",
    stderr: "ignore",
  });
  url = `http://127.0.0.1:${port}`;
  for (let i = 0; ; i++) {
    token = (await readFile(join(root, "support", "tokens", `api-${port}.token`), "utf8").catch(() => "")).trim();
    if (token && (await call("/api/health").catch(() => null))?.status === 200) break;
    if (i > 200) throw new Error("the server did not start");
    await Bun.sleep(50);
  }
}, TIMEOUT);

afterAll(async () => {
  proc?.kill();
  await proc?.exited;
  if (root) await rm(root, { recursive: true, force: true });
});

afterEach(async () => {
  await editCloud((c) => {
    delete c.access;
    delete c.failCreate;
  });
});

const readCloud = async (): Promise<Json> => JSON.parse((await readFile(cloudFile, "utf8").catch(() => "")) || "{}");

async function editCloud(change: (cloud: Json) => void): Promise<void> {
  const cloud = await readCloud();
  cloud.projects ??= {};
  change(cloud);
  await writeFile(cloudFile, JSON.stringify(cloud));
}

function entries(cloud: Json, id: string): Json[] {
  const list = cloud.projects?.[id];
  if (!list) throw new Error("the deploy wrote no entry for the project in BIFROST_SIMULATED_CLOUD_FILE");
  return list;
}

const node = (id: string, kind: string, name: string, x = 0) => ({ id, kind, name, position: { x, y: 0 } });
const SHOP = [node("q", "sqs", "Orders"), node("t", "dynamodb", "Items", 300), node("b", "s3", "Files", 600)];

const saveDiagram = async (id: string, nodes: Json[]) => {
  const put = await call(`/api/projects/${id}/diagram`, { version: 1, name: "Shop", nodes, edges: [], zones: [] }, "PUT");
  expect({ diagramSaved: put.status, error: put.body.error }).toEqual({ diagramSaved: 200, error: undefined });
};

async function newProject(nodes: Json[] = SHOP): Promise<{ id: string; folder: string }> {
  const created = await call("/api/projects", { name: `Shop ${crypto.randomUUID().slice(0, 8)}` });
  expect({ projectCreated: created.status }).toEqual({ projectCreated: 201 });
  await saveDiagram(created.body.id, nodes);
  return created.body;
}

const status = async (id: string): Promise<Json> => (await call(DEPLOY_API.status(id))).body;

async function poll<T>(what: string, read: () => Promise<T | null>): Promise<T> {
  for (let i = 0; i < 300; i++) {
    const value = await read();
    if (value !== null) return value;
    await Bun.sleep(30);
  }
  throw new Error(`timed out waiting for ${what}`);
}

const runEnd = (id: string, runId: string): Promise<Json> =>
  poll("the run to end", async () => {
    const s = await status(id);
    return !s.busy && s.run?.id === runId && s.run.status !== "running" ? s : null;
  });

async function run(id: string, body: Json = {}): Promise<string> {
  const started = await call(DEPLOY_API.start(id), { kind: "deploy", account: AWS_ACCOUNT, ...body });
  expect({ runStarted: started.status, error: started.body.error ?? null }).toEqual({ runStarted: 202, error: null });
  const ended = await runEnd(id, started.body.id);
  if (!ended.sync) throw new Error("the deploy status has no `sync` field");
  await poll("the check that starts when a run ends", async () => {
    const { sync } = await status(id);
    return !sync.checking && sync.clouds.length && sync.clouds.every((c: Json) => c.attemptedAt) ? sync : null;
  });
  return ended.run.status;
}

async function requestCheck(id: string): Promise<{ status: number; body: Json }> {
  const res = await send(`${url}/api/projects/${id}/deploy/check`, { method: "POST", headers: { "content-type": "application/json" } });
  const text = await res.text();
  return { status: res.status, body: text.startsWith("{") ? JSON.parse(text) : text };
}

async function check(id: string): Promise<Json> {
  const since = Date.now();
  const res = await requestCheck(id);
  expect({ checkRequest: res.status }).toEqual({ checkRequest: 202 });
  return poll("the check to end", async () => {
    const { sync } = await status(id);
    return !sync.checking && sync.clouds.every((c: Json) => Date.parse(c.attemptedAt) >= since) ? sync : null;
  });
}

const states = (sync: Json): Record<string, string | null> => Object.fromEntries(sync.blocks.map((b: Json) => [b.nodeId, b.state]));

const listed = async (id: string): Promise<Json> => {
  const { body } = await call("/api/projects");
  return (body.projects ?? body).find((p: Json) => p.id === id)?.sync;
};

async function deployStatusText(id: string): Promise<string> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createBifrostMcp({ bifrostUrl: `${url}/`, webUrl: "http://web.test/" }, send as typeof fetch).connect(serverSide);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientSide);
  const result = await client.callTool({ name: "get_deploy_status", arguments: { project: id } });
  await client.close();
  return (result.content as Json[]).map((c) => c.text ?? "").join("\n");
}

async function queueAddress(id: string): Promise<string> {
  const { body } = await call(`/api/projects/${id}/terraform`);
  const all = (body.files as Json[]).map((f) => f.content).join("\n");
  const name = [...all.matchAll(/resource "aws_sqs_queue" "(\w+)"/g)].map((m) => m[1]!).find((n) => !n.includes("dlq"));
  return `aws_sqs_queue.${name}`;
}

describe("cloud check", () => {
  test(
    "after a partial deploy and a second one that completes it, all 3 blocks are synced (q, t and b: synced, others: [])",
    async () => {
      const { id } = await newProject();
      const address = await queueAddress(id);
      await editCloud((c) => (c.failCreate = [address]));
      expect({ firstRun: await run(id) }).toEqual({ firstRun: "failed" });
      await editCloud((c) => delete c.failCreate);
      expect({ secondRun: await run(id) }).toEqual({ secondRun: "succeeded" });
      const sync = await check(id);
      expect({ state: sync.state, blocks: states(sync), others: sync.others }).toEqual({ state: "synced", blocks: { q: "synced", t: "synced", b: "synced" }, others: [] });
    },
    TIMEOUT,
  );

  test(
    "a table deleted and a queue changed outside Bifrost are missing and differs after a check (also in the project list), and the check leaves the cloud, the Terraform state and the diagram unchanged",
    async () => {
      const { id, folder } = await newProject();
      expect({ run: await run(id) }).toEqual({ run: "succeeded" });
      await editCloud((c) => {
        const list = entries(c, id).filter((e) => e.type !== "aws_dynamodb_table");
        for (const e of list) if (e.type === "aws_sqs_queue") e.changed = true;
        c.projects[id] = list;
      });
      const snapshot = async () => ({
        cloud: await readFile(cloudFile, "utf8"),
        terraformState: await readFile(join(folder, "deploy", "simulated-state.json"), "utf8"),
        diagram: JSON.stringify((await call(`/api/projects/${id}/diagram`)).body),
      });
      const before = await snapshot();
      const sync = await check(id);
      expect({ state: sync.state, blocks: states(sync) }).toEqual({ state: "missing", blocks: { q: "differs", t: "missing", b: "synced" } });
      expect(await snapshot()).toEqual(before);
      const inList = await listed(id);
      expect({ listState: inList?.state, listCheckedAt: inList?.checkedAt }).toEqual({ listState: "missing", listCheckedAt: sync.checkedAt });
    },
    TIMEOUT,
  );

  test(
    "a first deploy that fails leaving a queue outside the empty state shows it as outside_state, not imported, also in get_deploy_status",
    async () => {
      const { id } = await newProject([node("q", "sqs", "Orphan queue")]);
      expect({ run: await run(id) }).toEqual({ run: "failed" });
      const sync = await check(id);
      const tracked = ((await status(id)).deployment?.resources ?? []).length;
      expect({ state: sync.state, blocks: states(sync), tracked }).toEqual({ state: "outside_state", blocks: { q: "outside_state" }, tracked: 0 });
      const text = await deployStatusText(id);
      for (const line of [
        "Cloud state: Exists in the cloud, outside the state.",
        `Last successful check: ${sync.checkedAt}.`,
        "- Orphan queue (q): Exists in the cloud, outside the state",
      ])
        expect(text).toContain(line);
    },
    TIMEOUT,
  );

  test(
    "of 3 extra queues (untagged, tagged with another project id, tagged with this id but matching no block) only the last is reported, in others as aws_sqs_queue/old-orders, and every block stays synced",
    async () => {
      const { id } = await newProject();
      expect({ run: await run(id) }).toEqual({ run: "succeeded" });
      const tags = (projectId: string) => ({ ManagedBy: "bifrost", Project: "shop", BifrostProjectId: projectId });
      await editCloud((c) =>
        entries(c, id).push(
          { type: "aws_sqs_queue", name: "manual-queue" },
          { type: "aws_sqs_queue", name: "foreign-queue", tags: tags("another-project") },
          { type: "aws_sqs_queue", name: "old-orders", tags: tags(id) },
        ),
      );
      const sync = await check(id);
      expect({ blocks: states(sync), others: sync.others }).toEqual({
        blocks: { q: "synced", t: "synced", b: "synced" },
        others: [{ address: "aws_sqs_queue/old-orders", type: "aws_sqs_queue", cloud: "aws", issue: "outside_state" }],
      });
    },
    TIMEOUT,
  );

  test(
    "with Google Cloud logged out, its block has state null and error login_required while the AWS block stays synced, and the next check after logging in returns synced",
    async () => {
      const { id } = await newProject([node("q", "sqs", "Orders"), node("p", "pubsub", "Events", 300)]);
      await call(DEPLOY_API.settings(id), { profile: "default", region: "us-east-1", gcp: GCP }, "PUT");
      expect({ run: await run(id, { gcp: CONFIRMED }) }).toEqual({ run: "succeeded" });
      await editCloud((c) => (c.access = { gcp: "logged-out" }));
      const down = await check(id);
      const errors = (sync: Json) => Object.fromEntries(sync.clouds.map((c: Json) => [c.cloud, c.error]));
      expect({ state: down.state, blocks: states(down), errors: errors(down) }).toEqual({
        state: null,
        blocks: { q: "synced", p: null },
        errors: { aws: null, gcp: { code: "login_required", message: GCP_LOGIN } },
      });
      const text = await deployStatusText(id);
      for (const line of ["Cloud state: Could not be checked.", GCP_LOGIN, "- Events (p): Could not be checked"]) expect(text).toContain(line);
      await editCloud((c) => delete c.access);
      const up = await check(id);
      expect({ state: up.state, blocks: states(up), errors: errors(up) }).toEqual({ state: "synced", blocks: { q: "synced", p: "synced" }, errors: { aws: null, gcp: null } });
    },
    TIMEOUT,
  );

  test(
    "after a successful destroy every block, including one added and never deployed, is not_deployed and others is []",
    async () => {
      const { id } = await newProject();
      expect({ deploy: await run(id) }).toEqual({ deploy: "succeeded" });
      expect({ destroy: await run(id, { kind: "destroy", confirm: "destroy" }) }).toEqual({ destroy: "succeeded" });
      await saveDiagram(id, [...SHOP, node("n", "sns", "News", 900)]);
      const sync = await check(id);
      expect({ state: sync.state, blocks: states(sync), others: sync.others }).toEqual({
        state: "not_deployed",
        blocks: { q: "not_deployed", t: "not_deployed", b: "not_deployed", n: "not_deployed" },
        others: [],
      });
    },
    TIMEOUT,
  );

  test(
    "a check requested for a project that never started a deploy answers 200 with checking false, clouds [] and blocks not_deployed, even if no cloud answers",
    async () => {
      const { id } = await newProject();
      await editCloud((c) => (c.access = { aws: "no-answer", gcp: "no-answer" }));
      const res = await requestCheck(id);
      expect({ status: res.status, checking: res.body.sync?.checking, clouds: res.body.sync?.clouds }).toEqual({ status: 200, checking: false, clouds: [] });
      expect({ blocks: states(res.body.sync) }).toEqual({ blocks: { q: "not_deployed", t: "not_deployed", b: "not_deployed" } });
    },
    TIMEOUT,
  );

  test(
    "a deploy started while a check is stuck waiting for the cloud is accepted (202) and succeeds",
    async () => {
      const { id } = await newProject();
      expect({ first: await run(id) }).toEqual({ first: "succeeded" });
      await editCloud((c) => (c.access = { aws: "wait" }));
      const res = await requestCheck(id);
      expect({ status: res.status, checking: res.body.sync?.checking }).toEqual({ status: 202, checking: true });
      const started = await call(DEPLOY_API.start(id), { kind: "deploy", account: AWS_ACCOUNT });
      expect({ deployDuringCheck: started.status, error: started.body.error ?? null }).toEqual({ deployDuringCheck: 202, error: null });
      expect({ run: (await runEnd(id, started.body.id)).run.status }).toEqual({ run: "succeeded" });
    },
    TIMEOUT,
  );
});
