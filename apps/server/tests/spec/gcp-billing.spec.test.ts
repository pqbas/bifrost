import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { API, API_TOKEN_HEADER, DEPLOY_API, type Diagram } from "@bifrost/shared";
import { emptyWorkspace, node } from "../fixtures.js";

const TIMEOUT = 60_000;
const PROJECT = "sandbox-project";
const GOOGLE = "Billing must be enabled for activation of service(s) to proceed. UREQ_PROJECT_BILLING_NOT_FOUND (simulated)";
const EXPLANATION = `The Google Cloud project ${PROJECT} has no active billing account, so Google refused the deploy. To link one, open https://console.cloud.google.com/billing/linkedaccount?project=${PROJECT}, choose "Link a billing account" and select an active account. Then deploy again.`;

interface Status {
  run: { id: string; status: string; error?: string | null } | null;
  busy: boolean;
  stack?: { state: string };
}

let root = "";
let cloudFile = "";
let gcloudFile = "";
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
  root = await mkdtemp(join(tmpdir(), "bifrost-billing-"));
  cloudFile = join(root, "cloud.json");
  gcloudFile = join(root, "gcloud-state");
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
    BIFROST_SIMULATED_GCLOUD_FILE: gcloudFile,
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
const billingPath = (id: string) => `${DEPLOY_API.status(id)}/gcp/billing`;
const saveTarget = (id: string, reviewPlan: boolean) =>
  call(DEPLOY_API.settings(id), "PUT", { profile: "default", region: "us-east-1", reviewPlan, gcp: { project: PROJECT, region: "us-central1" } });

async function createProject(name: string): Promise<string> {
  const { id } = await call<{ id: string }>(API.projects, "POST", { name });
  const nodes: Diagram["nodes"] = [node("alpha", "pubsub", "alpha-events"), node("beta", "pubsub", "beta-events"), node("gamma", "pubsub", "gamma-events")];
  await call(API.diagram(id), "PUT", { ...emptyWorkspace(), nodes });
  return id;
}

const settled = (id: string) =>
  until("the run to stop", async () => {
    const status = await call<Status>(DEPLOY_API.status(id));
    return !status.run || status.run.status === "running" || (status.busy && status.run.status !== "review") ? null : status;
  });

const logOf = async (id: string, runId: string): Promise<string[]> =>
  (await call<{ lines: { text: string }[] }>(DEPLOY_API.runLog(id, runId))).lines.map((l) => l.text);

async function start(id: string): Promise<void> {
  const gcp = await call(`${DEPLOY_API.status(id)}/gcp/identity`);
  await call(DEPLOY_API.start(id), "POST", { kind: "deploy", gcp });
}

/** Deploys a new project with the given simulated cloud, which receives the planned addresses in plan order. */
async function deploy(name: string, values: (addresses: string[]) => object) {
  await cloud();
  const id = await createProject(name);
  await saveTarget(id, true);
  await start(id);
  const review = await settled(id);
  const addresses = (await logOf(id, review.run!.id)).flatMap((line) => /^(google_\S+): Plan to create/.exec(line)?.[1] ?? []);
  if (addresses.length < 3) throw new Error(`expected 3 planned addresses, saw ${JSON.stringify(addresses)}`);
  await call(DEPLOY_API.discard(id, review.run!.id), "POST", {});
  await settled(id);
  await saveTarget(id, false);
  await cloud(values(addresses));
  await start(id);
  const status = await settled(id);
  return { status, addresses, log: await logOf(id, status.run!.id) };
}

test("GET deploy/gcp/billing answers 200 with only {project, billing} read again on each request (missing, active, unchecked, unchecked when logged out), and 400 gcp_target_missing with no saved project", async () => {
  await cloud();
  const id = await createProject("Billing api");
  const empty = await request(billingPath(id));
  const withoutProject = { status: empty.status, code: ((await empty.json().catch(() => ({}))) as { code?: string }).code };
  await saveTarget(id, false);
  const ask = async (billing: string) => {
    await cloud({ billing: { [PROJECT]: billing } });
    const res = await request(billingPath(id));
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const missing = await ask("missing");
  const linked = await ask("active");
  const unchecked = await ask("unchecked");
  await writeFile(gcloudFile, "logged-out");
  const loggedOut = await ask("missing");
  await writeFile(gcloudFile, "");
  const answer = (billing: string) => ({ status: 200, body: { project: PROJECT, billing } });
  expect({ withoutProject, missing, linked, unchecked, loggedOut }).toEqual({
    withoutProject: { status: 400, code: "gcp_target_missing" },
    missing: answer("missing"),
    linked: answer("active"),
    unchecked: answer("unchecked"),
    loggedOut: answer("unchecked"),
  });
}, TIMEOUT);

test("a deploy where one resource fails with UREQ_PROJECT_BILLING_NOT_FOUND ends failed and partially_deployed, with run.error and the last log line equal to the plain billing explanation and Google's error kept in the log", async () => {
  const { status, log } = await deploy("Billing partial", ([, second]) => ({ failBilling: [second] }));
  expect({
    status: status.run!.status,
    stack: status.stack?.state,
    error: status.run!.error,
    lastLine: log.at(-1),
    googleErrorInLog: log.some((line) => line.includes(GOOGLE)),
  }).toEqual({ status: "failed", stack: "partially_deployed", error: EXPLANATION, lastLine: `Bifrost: failed. ${EXPLANATION}`, googleErrorInLog: true });
}, TIMEOUT);

test("when UREQ_PROJECT_BILLING_NOT_FOUND is only in the diagnostic detail, run.error is exactly the plain billing explanation", async () => {
  const { status } = await deploy("Billing detail", ([first]) => ({ failBilling: [first], failBillingIn: "detail" }));
  expect({ error: status.run!.error }).toEqual({ error: EXPLANATION });
}, TIMEOUT);

test("when another error comes first and a later resource has the billing code only in the second line of its error text, run.error is the other error unchanged, one space and the explanation", async () => {
  // The same failure without billing gives the text that must stay unchanged.
  const alone = await deploy("Other alone", ([first]) => ({ failCreate: [first] }));
  const mixed = await deploy("Other and billing", ([first, second, third]) => ({ failCreate: [first], failBilling: [second, third], failBillingIn: "text" }));
  const other = alone.status.run!.error!.replaceAll(alone.addresses[0]!, mixed.addresses[0]!);
  expect({ error: mixed.status.run!.error }).toEqual({ error: `${other} ${EXPLANATION}` });
}, TIMEOUT);
