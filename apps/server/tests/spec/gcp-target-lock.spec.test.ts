import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import * as shared from "@bifrost/shared";
import { API, API_TOKEN_HEADER, DEPLOY_API, type Diagram } from "@bifrost/shared";
import { emptyWorkspace, node } from "../fixtures.js";

const TIMEOUT = 60_000;
const OLD = { project: "sandbox-project", region: "us-central1" };
const NEW = { project: "simulated-project", region: "europe-west1" };

interface Status {
  run: { id: string; status: string; error?: string | null } | null;
  busy: boolean;
  settings: { region: string; gcp: { project: string; region: string } | null };
  deployment?: { gcp: { project: string; region: string } | null; resources: { address: string }[] } | null;
}

let root = "";
let cloudFile = "";
let base = "";
let token = "";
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

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "bifrost-gcp-lock-"));
  cloudFile = join(root, "cloud.json");
  const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  const { port } = probe;
  await probe.stop(true);
  base = `http://127.0.0.1:${port}`;
  const env = {
    PATH: process.env.PATH ?? "",
    HOME: root,
    BIFROST_PORT: String(port),
    BIFROST_URL: base,
    BIFROST_PROJECTS_DIR: join(root, "projects"),
    BIFROST_DATA_DIR: join(root, "data"),
    BIFROST_APP_SUPPORT_DIR: join(root, "support"),
    BIFROST_TOKEN_FILE: join(root, "api.token"),
    BIFROST_SIMULATED_GITHUB: "1",
    BIFROST_SIMULATED_GITHUB_DIR: join(root, "github"),
    BIFROST_SIMULATED_CLOUD: "1",
    BIFROST_SIMULATED_CLOUD_FILE: cloudFile,
    BIFROST_SIMULATED_GCLOUD_FILE: join(root, "gcloud-state"),
  };
  child = Bun.spawn([process.execPath, resolve(import.meta.dir, "../../src/main.ts")], { cwd: root, env, stdout: "ignore", stderr: "inherit" });
  await until("the server", async () => {
    token = (await Bun.file(env.BIFROST_TOKEN_FILE).text().catch(() => "")).trim();
    if (!token) return null;
    const health = await fetch(`${base}${API.health}`, { headers: { [API_TOKEN_HEADER]: token } }).catch(() => null);
    return health?.ok ? true : null;
  });
}, TIMEOUT);

afterAll(async () => {
  child?.kill("SIGKILL");
  await child?.exited;
  await rm(root, { recursive: true, force: true });
});

const request = (path: string, method = "GET", body?: unknown) =>
  fetch(`${base}${path}`, {
    method,
    headers: { [API_TOKEN_HEADER]: token, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

async function call<T = unknown>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await request(path, method, body);
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text}`);
  return (text ? JSON.parse(text) : null) as T;
}

const cloud = (values: object = {}) => writeFile(cloudFile, JSON.stringify(values));
const statusOf = (id: string) => call<Status>(DEPLOY_API.status(id));

async function save(id: string, gcp: { project: string; region: string }, region = "us-east-1", reviewPlan = false) {
  const res = await request(DEPLOY_API.settings(id), "PUT", { profile: "default", region, reviewPlan, gcp });
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  return { status: res.status, error: body.error ?? null };
}

async function createProject(name: string, nodes: Diagram["nodes"]): Promise<string> {
  const { id } = await call<{ id: string }>(API.projects, "POST", { name });
  await call(API.diagram(id), "PUT", { ...emptyWorkspace(), nodes });
  return id;
}

const settled = (id: string) =>
  until("the run to stop", async () => {
    const status = await statusOf(id);
    return !status.run || status.run.status === "running" || (status.busy && status.run.status !== "review") ? null : status;
  });

async function start(id: string, aws = false): Promise<void> {
  const gcp = await call(`${DEPLOY_API.status(id)}/gcp/identity`);
  const account = aws ? (await call<{ account: string }>(DEPLOY_API.identity(id))).account : undefined;
  await call(DEPLOY_API.start(id), "POST", { kind: "deploy", gcp, account });
}

async function failedWithOnlyApis(name: string, awsNodes: Diagram["nodes"] = []): Promise<string> {
  const aws = awsNodes.length > 0;
  await cloud();
  const id = await createProject(name, [node("alpha", "pubsub", "alpha-events"), ...awsNodes]);
  await save(id, OLD, "us-east-1", true);
  await start(id, aws);
  const review = await settled(id);
  const { lines } = await call<{ lines: { text: string }[] }>(DEPLOY_API.runLog(id, review.run!.id));
  const topics = lines.flatMap((l) => /^(google_pubsub_topic\.\S+): Plan to create/.exec(l.text)?.[1] ?? []);
  if (topics.length === 0) throw new Error("setup expected a planned google_pubsub_topic");
  await call(DEPLOY_API.discard(id, review.run!.id), "POST", {});
  await settled(id);
  await save(id, OLD);
  await cloud({ failCreate: topics });
  await start(id, aws);
  const status = await settled(id);
  const google = (status.deployment?.resources ?? []).map((r) => r.address).filter((a) => a.startsWith("google_"));
  if (status.run!.status !== "failed" || google.length === 0 || google.some((a) => !a.startsWith("google_project_service.")))
    throw new Error(`setup expected a failed deploy with only API enablements, got ${status.run!.status} ${JSON.stringify(google)}`);
  await cloud();
  return id;
}

test("after a deploy fails with only API enablements tracked, saving a new Google Cloud project, then a new region, then both each answers 200 and the deploy status returns the new target", async () => {
  const id = await failedWithOnlyApis("Only apis save");
  const seen = [];
  for (const target of [{ ...OLD, project: NEW.project }, { project: NEW.project, region: NEW.region }, OLD]) {
    const { status } = await save(id, target);
    seen.push({ status, gcp: (await statusOf(id)).settings.gcp });
  }
  expect({ seen }).toEqual({
    seen: [
      { status: 200, gcp: { ...OLD, project: NEW.project } },
      { status: 200, gcp: NEW },
      { status: 200, gcp: OLD },
    ],
  });
}, TIMEOUT);

test("after changing the project with only API enablements tracked, the next deploy succeeds in the new project without a destroy (run.status is succeeded, deployment.gcp is the new target)", async () => {
  const id = await failedWithOnlyApis("Only apis redeploy");
  expect({ save: await save(id, NEW) }).toEqual({ save: { status: 200, error: null } });
  await start(id);
  const done = await settled(id);
  const gcp = done.deployment?.gcp;
  expect({ run: done.run!.status, error: done.run!.error ?? null, project: gcp?.project, region: gcp?.region }).toEqual({ run: "succeeded", error: null, ...NEW });
}, TIMEOUT);

test("once the deploy in the new project creates a topic, changing the target again answers 409 'There are resources deployed in simulated-project (europe-west1). Destroy them before changing the Google Cloud project or region.'", async () => {
  const id = await failedWithOnlyApis("Only apis relock");
  expect({ save: await save(id, NEW) }).toEqual({ save: { status: 200, error: null } });
  await start(id);
  await settled(id);
  expect({ locked: await save(id, OLD) }).toEqual({
    locked: { status: 409, error: "There are resources deployed in simulated-project (europe-west1). Destroy them before changing the Google Cloud project or region." },
  });
}, TIMEOUT);

test("a successfully deployed diagram with only a Vertex AI block accepts a new Google Cloud project and region (200, status returns them)", async () => {
  await cloud();
  const id = await createProject("Vertex only", [node("ai", "vertexAi", "Model")]);
  await save(id, OLD);
  await start(id);
  const done = await settled(id);
  expect({ run: done.run!.status }).toEqual({ run: "succeeded" });
  const saved = await save(id, NEW);
  expect({ ...saved, gcp: (await statusOf(id)).settings.gcp }).toEqual({ status: 200, error: null, gcp: NEW });
}, TIMEOUT);

test("with AWS resources deployed and only Google Cloud API enablements, the Google Cloud target changes (200) while changing the AWS region still answers 409", async () => {
  const id = await failedWithOnlyApis("Both clouds", [node("queue", "sqs", "orders")]);
  const google = await save(id, NEW);
  const aws = await save(id, (await statusOf(id)).settings.gcp!, "eu-west-1");
  expect({ google: google.status, aws: aws.status }).toEqual({ google: 200, aws: 409 });
}, TIMEOUT);

test("shared rule locksGcpTarget([{type}]) is false for an empty list, only google_project_service, and AWS resources, and true for google_project_service plus another Google Cloud resource", () => {
  const rule = (shared as Record<string, unknown>).locksGcpTarget as ((resources: { type: string }[]) => boolean) | undefined;
  expect({ exported: typeof rule }).toEqual({ exported: "function" });
  const of = (...types: string[]) => rule!(types.map((type) => ({ type })));
  expect({
    empty: of(),
    onlyApis: of("google_project_service", "google_project_service"),
    apisAndBucket: of("google_project_service", "google_storage_bucket"),
    cloudRun: of("google_cloud_run_v2_service"),
    aws: of("aws_sqs_queue", "aws_s3_bucket"),
    awsAndApis: of("aws_sqs_queue", "google_project_service"),
  }).toEqual({ empty: false, onlyApis: false, apisAndBucket: true, cloudRun: true, aws: false, awsAndApis: false });
});
