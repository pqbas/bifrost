import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { API_TOKEN_HEADER, DEPLOY_API, SERVICE_KEYS_API } from "@bifrost/shared";
import { TerraformValidator, terraformBin } from "../../server/tests/terraform-validator.js";
import { createBifrostMcp } from "../src/server.js";

// Black box: the real server with the simulated cloud, driven over HTTP and MCP.
const MAIN = resolve(import.meta.dir, "../../server/src/main.ts");
const SECRET = "sk-live-do-not-leak-9876";
const AWS_ACCOUNT = "123456789012";
const GCP = { project: "sandbox-project", region: "us-central1" };
const CONFIRMED = { account: "simulated@example.com", ...GCP };

type Json = any;
type Node = { id: string; kind: string; position: { x: number; y: number }; name?: string; properties?: Json };

let stop: (() => Promise<void>) | null = null;
afterEach(async () => {
  await stop?.();
  stop = null;
});

async function server(extra: Record<string, string> = {}) {
  const root = await mkdtemp(join(tmpdir(), "bifrost-gcp-"));
  const probe = Bun.serve({ port: 0, fetch: () => new Response() });
  const port = probe.port;
  await probe.stop(true);
  const stateFile = join(root, "gcloud-state");
  await mkdir(join(root, "home"));
  const env: Record<string, string> = {
    PATH: process.env.PATH ?? "",
    HOME: join(root, "home"),
    BIFROST_PORT: String(port),
    BIFROST_APP_SUPPORT_DIR: join(root, "support"),
    BIFROST_PROJECTS_DIR: join(root, "projects"),
    BIFROST_DATA_DIR: join(root, "data"),
    BIFROST_SIMULATED_CLOUD: "1",
    BIFROST_SIMULATED_GITHUB: "1",
    BIFROST_SIMULATED_GCLOUD_FILE: stateFile,
    ...extra,
  };
  const proc = Bun.spawn([process.execPath, MAIN], { env, stdout: "ignore", stderr: "ignore" });
  stop = async () => {
    proc.kill();
    await proc.exited;
    await rm(root, { recursive: true, force: true });
  };

  const url = `http://127.0.0.1:${port}`;
  let token = "";
  const send = (input: string | URL | Request, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    headers.set(API_TOKEN_HEADER, token);
    return fetch(input, { ...init, headers });
  };
  const call = async (path: string, body?: unknown, method = body === undefined ? "GET" : "POST"): Promise<{ status: number; body: Json }> => {
    const res = await send(url + path, body === undefined ? { method } : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: text.startsWith("{") ? JSON.parse(text) : text };
  };
  for (let i = 0; ; i++) {
    token = (await readFile(join(root, "support", "tokens", `api-${port}.token`), "utf8").catch(() => "")).trim();
    if (token && (await call("/api/health").catch(() => null))?.status === 200) break;
    if (i > 200) throw new Error("the server did not start");
    await Bun.sleep(50);
  }

  const project = async (name: string, nodes: Node[] = [], edges: [string, string][] = [], zones: Json[] = []) => {
    const created = await call("/api/projects", { name });
    expect(created.status).toBe(201);
    const diagram = { version: 1, name, nodes, edges: edges.map(([source, target]) => ({ id: `${source}-${target}`, source, target })), zones };
    const put = await call(`/api/projects/${created.body.id}/diagram`, diagram, "PUT");
    expect([put.status, put.body.error]).toEqual([200, undefined]);
    return created.body as { id: string; folder: string };
  };
  const terraform = async (id: string) => {
    const { status, body } = await call(`/api/projects/${id}/terraform`);
    expect(status).toBe(200);
    return { files: body.files as { name: string; content: string }[], all: (body.files as Json[]).map((f) => f.content).join("\n"), warnings: body.warnings as { message: string; blocksDeploy: boolean }[] };
  };
  const status = async (id: string) => (await call(DEPLOY_API.status(id))).body;
  const finished = async (id: string, until: (s: Json) => boolean = (s) => !s.busy) => {
    for (let i = 0; i < 600; i++) {
      const s = await status(id);
      if (until(s)) return s;
      await Bun.sleep(50);
    }
    throw new Error("the run did not finish");
  };
  const chooseGcp = async (id: string, extraSettings: Json = {}) => {
    const res = await call(DEPLOY_API.settings(id), { profile: "default", region: "us-east-1", reviewPlan: false, gcp: GCP, ...extraSettings }, "PUT");
    expect(res.status).toBe(200);
    return res.body;
  };
  const gcloud = (state: string) => writeFile(stateFile, state);
  return { root, url, send, call, project, terraform, status, finished, chooseGcp, gcloud };
}

type Server = Awaited<ReturnType<typeof server>>;

async function mcp(s: Server) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createBifrostMcp({ bifrostUrl: `${s.url}/`, webUrl: "http://web.test/" }, s.send as typeof fetch).connect(serverSide);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientSide);
  const tool = async (name: string, args: Json = {}) => {
    const result = await client.callTool({ name, arguments: args });
    return { text: (result.content as Json[]).map((c) => c.text ?? "").join("\n"), isError: result.isError === true };
  };
  return { client, tool };
}

const block = (id: string, kind: string, properties?: Json, x = 0, y = 0, name = id): Node => ({
  id,
  kind,
  name,
  position: { x, y },
  ...(properties ? { properties: { kind, ...properties } } : {}),
});

const LABELS: Record<string, string> = {
  gcpApiGateway: "API Gateway",
  cloudLoadBalancing: "Cloud Load Balancing",
  cloudRun: "Cloud Run",
  cloudFunctions: "Cloud Functions",
  firestore: "Firestore",
  cloudSql: "Cloud SQL",
  memorystore: "Memorystore",
  cloudStorage: "Cloud Storage",
  pubsub: "Pub/Sub",
  eventarc: "Eventarc",
  cloudScheduler: "Cloud Scheduler",
  workflows: "Workflows",
  vertexAi: "Vertex AI",
};
const KINDS = Object.keys(LABELS);
const COMPUTE = ["cloudRun", "cloudFunctions"];
const WIRES: [string[], string[]][] = [
  [["gcpApiGateway", "cloudLoadBalancing"], COMPUTE],
  [COMPUTE, ["firestore", "cloudSql", "memorystore", "cloudStorage", "pubsub", "workflows", "vertexAi", "externalService"]],
  [["pubsub"], [...COMPUTE, "eventarc"]],
  [["cloudStorage"], ["eventarc"]],
  [["eventarc"], [...COMPUTE, "workflows"]],
  [["cloudScheduler"], [...COMPUTE, "pubsub", "workflows"]],
  [["workflows"], [...COMPUTE, "pubsub", "firestore", "vertexAi"]],
];
const PAIRS = WIRES.flatMap(([from, to]) => from.flatMap((f) => to.map((t) => [f, t] as [string, string])));

describe("google cloud", () => {
  test("a diagram with all 13 Google blocks, AWS blocks and both zones comes back unchanged and only warns about the block in the wrong zone", async () => {
    const s = await server();
    const zones = [
      { id: "zg", title: "GCP", position: { x: 0, y: 0 }, width: 900, height: 600, provider: "gcp" },
      { id: "za", title: "AWS", position: { x: 1000, y: 0 }, width: 480, height: 300, provider: "aws" },
    ];
    const nodes = [...KINDS.map((k, i) => block(k, k, undefined, 40 + (i % 5) * 150, 40 + Math.floor(i / 5) * 150)), block("fn", "lambda", undefined, 1040, 40), block("lost", "cloudRun", undefined, 1200, 100)];
    const p = await s.project("Zones", nodes, [], zones);

    const saved = (await s.call(`/api/projects/${p.id}/diagram`)).body;
    expect(saved.zones).toEqual(zones);
    expect(saved.nodes.map((n: Node) => n.kind)).toEqual(nodes.map((n) => n.kind));

    const wrong = (await s.terraform(p.id)).warnings.filter((w) => w.message.includes("inside the"));
    expect(wrong.map((w) => [w.message, w.blocksDeploy])).toEqual([['Cloud Run "lost" is a Google Cloud block inside the AWS zone "AWS".', false]]);
  });

  test("an agent over MCP makes every allowed wire, gets the reason for refused ones that HTTP also reports, and cannot deploy", async () => {
    const s = await server();
    const { client, tool } = await mcp(s);
    await tool("create_project", { name: "Wires" });
    const names = [...KINDS, "externalService", "lambda"];
    const added = await tool("apply_changes", { project: "Wires", changes: names.map((k) => ({ op: "addBlock", kind: k, name: k })) });
    expect(added.isError).toBe(false);
    for (const [from, to] of PAIRS) {
      const r = await tool("connect_blocks", { project: "Wires", from, to });
      expect([from, to, r.isError ? r.text : "ok"]).toEqual([from, to, "ok"]);
    }
    const refused: [string, string, string][] = [
      ["cloudRun", "lambda", "Cloud Run is in Google Cloud and Lambda is in AWS. Blocks in different clouds can't be connected."],
      ["lambda", "firestore", "Lambda is in AWS and Firestore is in Google Cloud. Blocks in different clouds can't be connected."],
      ["eventarc", "externalService", "Eventarc can't connect to External service. In Google Cloud it only connects to Cloud Run, Cloud Functions or Workflows."],
      ["externalService", "cloudRun", "External service doesn't call other services. Draw the arrow to it from Cloud Run or Cloud Functions."],
      ["cloudRun", "cloudRun", "A block can't connect to itself."],
    ];
    for (const [from, to, reason] of refused) {
      const r = await tool("connect_blocks", { project: "Wires", from, to });
      expect(r.isError).toBe(true);
      expect(r.text).toContain(reason);
    }
    const computeToCompute = await tool("connect_blocks", { project: "Wires", from: "cloudRun", to: "cloudFunctions" });
    expect(computeToCompute.isError).toBe(true);
    expect(computeToCompute.text).toContain("Cloud Run can't connect to Cloud Functions. In Google Cloud it only connects to ");
    expect(computeToCompute.text).not.toContain("AWS");

    const p = await s.project("Parity", [block("run", "cloudRun"), block("fn", "lambda")], [["run", "fn"]]);
    const [warning] = (await s.terraform(p.id)).warnings.filter((w) => w.blocksDeploy);
    expect(warning?.message).toBe(`Cloud Run "run" -> Lambda "fn": ${refused[0]![2]}`);

    const catalog = (await tool("get_catalog")).text;
    for (const kind of KINDS) expect(catalog).toContain(`- ${kind}:`);
    expect((await tool("get_terraform", { project: "Wires", file: "main.tf" })).text).toContain("google_cloud_run_v2_service");
    const tools = (await client.listTools()).tools.map((t) => t.name);
    for (const name of tools) expect(name).not.toMatch(/apply_run|approve|destroy|publish|push|invite|start/);
    await client.close();
  }, 60_000);

  test("a Google-only diagram generates google Terraform with its own service accounts, the needed APIs and no AWS, Owner or Editor", async () => {
    const s = await server();
    const p = await s.project(
      "Shop",
      [block("run", "cloudRun"), block("fn", "cloudFunctions"), block("files", "cloudStorage"), block("lb", "cloudLoadBalancing"), block("ai", "externalService", { service: "openai" })],
      [["run", "files"], ["run", "ai"], ["lb", "fn"]],
    );
    const tf = await s.terraform(p.id);
    expect(tf.all).toContain("hashicorp/google");
    expect(tf.all).not.toMatch(/hashicorp\/aws|"aws_|\baws_region\b/);
    expect(tf.all).not.toMatch(/roles\/owner|roles\/editor|_iam_policy|_iam_binding|google_service_account_key/);
    for (const type of ["google_cloud_run_v2_service", "google_cloudfunctions2_function", "google_storage_bucket", "google_service_account", "google_project_service", "google_secret_manager_secret"]) expect(tf.all).toContain(type);
    for (const api of ["run", "cloudfunctions", "compute", "storage", "secretmanager", "iam"]) expect(tf.all).toContain(`${api}.googleapis.com`);
    for (const api of ["sqladmin", "redis", "firestore", "aiplatform"]) expect(tf.all).not.toContain(`${api}.googleapis.com`);
    expect(tf.all).toContain("roles/storage.objectUser");
    expect(tf.all).toContain("roles/secretmanager.secretAccessor");
    expect(tf.all).not.toContain("roles/datastore.user");
    expect(tf.warnings).toContainEqual(expect.objectContaining({ message: 'Cloud Load Balancing "lb": add a domain. Google needs it to issue the HTTPS certificate.', blocksDeploy: true }));
  });

  test("an AWS-only project with an external service and a generic zone generates the same Terraform as before Google Cloud existed", async () => {
    const s = await server();
    const p = await s.project(
      "Golden",
      [block("api", "apiGateway"), block("web", "lambda"), block("queue", "sqs"), block("table", "dynamodb"), block("files", "s3"), block("ai", "externalService", { service: "openai" })],
      [["api", "web"], ["web", "queue"], ["web", "table"], ["web", "files"], ["web", "ai"]],
      [{ id: "z", title: "Zone", position: { x: 0, y: 0 }, width: 480, height: 300 }],
    );
    const tf = await s.terraform(p.id);
    expect(tf.all).not.toContain("google");
    const hash = new Bun.CryptoHasher("sha256").update(JSON.stringify(tf.files.map((f) => [f.name, f.content]))).digest("hex");
    expect(hash).toBe("52b0ea358c84850c83868b1f4d332ece1c3f59b2e12c0759ff8138315d6a5491");
  });

  test("a two-cloud project deploys after confirming both targets, stores the key in each cloud without leaking it, and destroys everything", async () => {
    const s = await server();
    const p = await s.project(
      "Both",
      [block("run", "cloudRun"), block("fn", "lambda"), block("ai", "externalService", { service: "openai" })],
      [["run", "ai"], ["fn", "ai"]],
    );
    const settings = await s.chooseGcp(p.id);
    expect(settings.settings.gcp).toEqual(GCP);
    expect(settings.targets.deploy).toEqual(["aws", "gcp"]);
    expect((await s.call(`/api/projects/${p.id}/deploy/gcp/identity`)).body).toEqual(CONFIRMED);
    const tools = (await s.call(`/api/system/tools?project=${p.id}`)).body.tools;
    for (const id of ["terraform", "aws", "gcloud"]) expect(tools.find((t: Json) => t.id === id)?.required).toBe(true);
    expect((await s.call(SERVICE_KEYS_API.key(p.id, "ai"), { service: "openai", value: SECRET }, "PUT")).status).toBeLessThan(300);

    const started = await s.call(DEPLOY_API.start(p.id), { kind: "deploy", account: AWS_ACCOUNT, gcp: CONFIRMED });
    expect(started.status).toBe(202);
    expect(started.body.clouds).toEqual(["aws", "gcp"]);
    expect(started.body.gcp).toEqual(CONFIRMED);
    const done = await s.finished(p.id);
    expect(done.run.status).toBe("succeeded");
    expect(done.run.plan.resources.every((r: Json) => r.status === "done")).toBe(true);
    expect(JSON.stringify(done.run.outputs)).toMatch(/run_url.*https:\/\//);
    expect(done.deployment.gcp).toEqual(CONFIRMED);
    const log = JSON.stringify((await s.call(DEPLOY_API.runLog(p.id, started.body.id))).body);
    expect(log).toContain("Google account simulated@example.com, project sandbox-project, region us-central1.");
    expect(log).toMatch(/stored in [^ /]+ \(Google Secret Manager\)\./);
    expect(log + JSON.stringify(done) + (await s.terraform(p.id)).all).not.toContain(SECRET);

    const moved = await s.call(DEPLOY_API.settings(p.id), { profile: "default", region: "us-east-1", reviewPlan: false, gcp: null }, "PUT");
    expect([moved.status, moved.body.error]).toEqual([409, "There are resources deployed in sandbox-project (us-central1). Destroy them before changing the Google Cloud project or region."]);

    expect((await s.call(DEPLOY_API.start(p.id), { kind: "destroy", account: AWS_ACCOUNT, gcp: CONFIRMED, confirm: "destroy" })).status).toBe(202);
    const gone = await s.finished(p.id);
    expect(gone.run.status).toBe("succeeded");
    expect(gone.deployment?.resources ?? []).toEqual([]);
  }, 60_000);

  test("a missing gcloud, login, access, target, confirmation or domain, or an account changed during review, refuses with its message and starts nothing", async () => {
    const s = await server();
    const p = await s.project("Errors", [block("run", "cloudRun")]);
    const start = (body: Json = { kind: "deploy", gcp: CONFIRMED }) => s.call(DEPLOY_API.start(p.id), body);
    const check = () => s.call(`/api/projects/${p.id}/deploy/gcp/identity`);

    const noTarget = await start();
    expect([noTarget.status, noTarget.body.code]).toEqual([400, "gcp_target_missing"]);
    const bad = await s.call(DEPLOY_API.settings(p.id), { profile: "default", region: "us-east-1", gcp: { project: "Bad_Id", region: "us-central1" } }, "PUT");
    expect([bad.status, bad.body.error]).toEqual([400, "gcp.project must be a Google Cloud project id"]);
    await s.chooseGcp(p.id, { reviewPlan: true });

    for (const [state, http, code] of [["missing", 503, "gcloud_missing"], ["logged-out", 400, "gcloud_login_required"], ["no-access", 400, "gcp_project_inaccessible"], ["check-failed", 503, "gcp_check_failed"]] as const) {
      await s.gcloud(state);
      for (const r of [await check(), await start()]) expect([state, r.status, r.body.code]).toEqual([state, http, code]);
    }
    await s.gcloud("other-account");
    const changed = await start();
    expect(changed.status).toBe(409);
    expect(changed.body.error).toContain("but the current target is other@example.com, sandbox-project, us-central1");
    await s.gcloud("ready");

    const unconfirmed = await start({ kind: "deploy" });
    expect([unconfirmed.status, unconfirmed.body.error]).toEqual([400, "gcp must be the confirmed {account, project, region}"]);
    const extraCloud = await start({ kind: "deploy", account: AWS_ACCOUNT, gcp: CONFIRMED });
    expect([extraCloud.status, extraCloud.body.error]).toEqual([400, "AWS is not a target of this run. Review the target and confirm again."]);
    expect((await s.status(p.id)).run).toBeNull();

    const lb = await s.project("No domain", [block("run", "cloudRun"), block("lb", "cloudLoadBalancing")], [["lb", "run"]]);
    await s.chooseGcp(lb.id);
    const noDomain = await s.call(DEPLOY_API.start(lb.id), { kind: "deploy", gcp: CONFIRMED });
    expect([noDomain.status, noDomain.body.error]).toEqual([400, 'Cannot deploy: Cloud Load Balancing "lb": add a domain. Google needs it to issue the HTTPS certificate.']);

    const run = (await start()).body;
    await s.finished(p.id, (st) => st.run?.steps.some((x: Json) => x.id === "review" && x.status === "running") || st.run?.status === "review");
    await s.gcloud("logged-out");
    const approve = await s.call(DEPLOY_API.approve(p.id, run.id), {});
    expect([approve.status, approve.body.code]).toEqual([400, "gcloud_login_required"]);
    const waiting = await s.status(p.id);
    expect(waiting.busy).toBe(true);
    expect(waiting.deployment?.resources ?? []).toEqual([]);
    await s.gcloud("ready");
    expect((await s.call(DEPLOY_API.approve(p.id, run.id), {})).status).toBeLessThan(300);
    expect((await s.finished(p.id)).run.status).toBe("succeeded");
  }, 60_000);

  test("when one cloud fails, in apply or storing keys, the other resources stay tracked with their result and can be destroyed", async () => {
    const s = await server({ BIFROST_SIMULATED_KEYS_FAIL: "aws" });
    const keys = await s.project("Keys", [block("run", "cloudRun"), block("fn", "lambda"), block("ai", "externalService", { service: "openai" })], [["run", "ai"], ["fn", "ai"]]);
    await s.chooseGcp(keys.id);
    await s.call(SERVICE_KEYS_API.key(keys.id, "ai"), { service: "openai", value: SECRET }, "PUT");
    const run = (await s.call(DEPLOY_API.start(keys.id), { kind: "deploy", account: AWS_ACCOUNT, gcp: CONFIRMED })).body;
    const after = await s.finished(keys.id);
    expect(after.run.status).toBe("failed");
    expect(after.run.error).toContain("in AWS.");
    expect(after.run.error).not.toContain("in Google Cloud.");
    expect(JSON.stringify((await s.call(DEPLOY_API.runLog(keys.id, run.id))).body)).toContain("(Google Secret Manager).");

    const p = await s.project("Partial", [block("fn", "lambda"), block("bad", "cloudStorage", undefined, 0, 0, "fail files")]);
    await s.chooseGcp(p.id);
    await s.call(DEPLOY_API.start(p.id), { kind: "deploy", account: AWS_ACCOUNT, gcp: CONFIRMED });
    const failed = await s.finished(p.id);
    expect(failed.run.status).toBe("failed");
    expect(failed.run.plan.resources.some((r: Json) => r.nodeIds.includes("bad") && r.status === "failed")).toBe(true);
    const types: string[] = failed.deployment.resources.map((r: Json) => r.type);
    expect(types.length).toBeGreaterThan(0);
    expect(failed.targets.destroy.length).toBeGreaterThan(0);

    const targets: string[] = failed.targets.destroy;
    const res = await s.call(DEPLOY_API.start(p.id), { kind: "destroy", confirm: "destroy", ...(targets.includes("aws") ? { account: AWS_ACCOUNT } : {}), ...(targets.includes("gcp") ? { gcp: CONFIRMED } : {}) });
    expect(res.status).toBe(202);
    expect((await s.finished(p.id)).deployment?.resources ?? []).toEqual([]);
  }, 60_000);

  test.skipIf(!terraformBin)("the Terraform of every Google block alone and every allowed wire alone passes terraform validate", async () => {
    const s = await server();
    const validator = new TerraformValidator(s.root);
    const make = (kind: string, id: string) =>
      block(id, kind, kind === "cloudLoadBalancing" ? { domain: "shop.example.com" } : kind === "externalService" ? { service: "openai" } : undefined);
    const cases: [string, Node[], [string, string][]][] = [
      ...KINDS.map((k) => [k, [make(k, "a")], []] as [string, Node[], [string, string][]]),
      ...PAIRS.map(([f, t]) => [`${f} to ${t}`, [make(f, "a"), make(t, "b")], [["a", "b"]]] as [string, Node[], [string, string][]]),
    ];
    for (const [i, [label, nodes, edges]] of cases.entries()) {
      const p = await s.project(`Case ${i}`, nodes, edges);
      expect((await s.terraform(p.id)).all).toContain("hashicorp/google");
      const result = await validator.validate(join(p.folder, "terraform")).then(() => "ok", (e: Error) => e.message);
      expect([label, result]).toEqual([label, "ok"]);
    }
  }, 900_000);
});
