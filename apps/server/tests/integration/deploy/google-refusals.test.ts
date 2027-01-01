import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  API,
  API_TOKEN_HEADER,
  DEPLOY_API,
  type DeployRun,
  type DeployRunLogResponse,
  type DeployRunsResponse,
  type DeployStatusResponse,
  type Diagram,
  type GcpIdentity,
  type TerraformResponse,
} from "@bifrost/shared";
import type { GcloudState } from "../../../src/features/deploy/google/adapters/simulated.js";
import { emptyWorkspace, node } from "../../fixtures.js";

const GCP: GcpIdentity = { account: "simulated@example.com", project: "sandbox-project", region: "us-central1" };
const AWS_ACCOUNT = "123456789012";
const TARGET = { project: GCP.project, region: GCP.region };
const OTHER_ACCOUNT =
  "You confirmed simulated@example.com, sandbox-project, us-central1, but the current target is other@example.com, sandbox-project, us-central1. Review it and confirm again.";
const GCP_REQUIRED: Refusal = { status: 400, error: "gcp must be the confirmed {account, project, region}" };
const TARGET_MISSING: Refusal = { status: 400, code: "gcp_target_missing", error: "Choose the Google Cloud project and region first." };
const NO_DOMAIN = 'Cloud Load Balancing "Front": add a domain. Google needs it to issue the HTTPS certificate.';

interface Refusal {
  status: number;
  code?: string;
  error: string;
}

const REFUSALS: ReadonlyArray<[GcloudState, Refusal]> = [
  ["missing", { status: 503, code: "gcloud_missing", error: 'Could not run "gcloud". Install the Google Cloud CLI or set BIFROST_GCLOUD_BIN.' }],
  [
    "logged-out",
    { status: 400, code: "gcloud_login_required", error: 'You are not signed in to Google Cloud or the session expired. Run "gcloud auth application-default login" and try again.' },
  ],
  [
    "no-access",
    {
      status: 400,
      code: "gcp_project_inaccessible",
      error: "simulated@example.com can't access the Google Cloud project sandbox-project. Choose another project or ask its owner for access.",
    },
  ],
  ["check-failed", { status: 503, code: "gcp_check_failed", error: "Could not check the Google Cloud account: simulated failure. Try again." }],
  ["other-account", { status: 409, error: OTHER_ACCOUNT }],
];

interface Project {
  id: string;
  folder: string;
}

interface Running {
  child: Bun.Subprocess;
  base: string;
  token: string;
}

const servers = new Set<Bun.Subprocess>();
const dirs: string[] = [];
let stateFile = "";
let current: Running;

async function until<T>(what: string, attempt: () => Promise<T | null>, pauseMs = 20): Promise<T> {
  const deadline = Date.now() + 40_000;
  while (Date.now() < deadline) {
    const value = await attempt();
    if (value !== null) return value;
    await Bun.sleep(pauseMs);
  }
  throw new Error(`timed out waiting for ${what}`);
}

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "bifrost-google-refusals-"));
  dirs.push(dir);
  return dir;
}

/** Starts the real server on the simulated cloud. The same `dir` again is a restart over the same data. */
async function serve(dir: string, env: Record<string, string>): Promise<Running> {
  const tokenFile = join(dir, "api.token");
  const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  const { port } = probe;
  await probe.stop(true);
  await rm(tokenFile, { force: true });
  const child = Bun.spawn([process.execPath, resolve(import.meta.dir, "../../../src/main.ts")], {
    cwd: dir,
    env: {
      PATH: process.env.PATH ?? "",
      HOME: dir,
      BIFROST_PORT: String(port),
      BIFROST_PROJECTS_DIR: join(dir, "projects"),
      BIFROST_DATA_DIR: join(dir, "data"),
      BIFROST_APP_SUPPORT_DIR: join(dir, "support"),
      BIFROST_TOKEN_FILE: tokenFile,
      BIFROST_SIMULATED_GITHUB: "1",
      BIFROST_SIMULATED_GITHUB_DIR: join(dir, "github"),
      BIFROST_SIMULATED_CLOUD: "1",
      ...env,
    },
    stdout: "ignore",
    stderr: "inherit",
  });
  servers.add(child);
  const base = `http://127.0.0.1:${port}`;
  return until("the server", async () => {
    if (child.exitCode !== null) throw new Error(`the server exited with code ${child.exitCode}`);
    const token = (await Bun.file(tokenFile).text().catch(() => "")).trim();
    if (!token) return null;
    const health = await fetch(`${base}${API.health}`, { headers: { [API_TOKEN_HEADER]: token } }).catch(() => null);
    return health?.ok ? { child, base, token } : null;
  });
}

async function stop(child: Bun.Subprocess): Promise<void> {
  child.kill("SIGTERM");
  await child.exited;
  servers.delete(child);
}

const send = (path: string, method = "GET", body?: unknown): Promise<Response> =>
  fetch(`${current.base}${path}`, {
    method,
    headers: { [API_TOKEN_HEADER]: current.token, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

async function read<T>(path: string): Promise<T> {
  const res = await send(path);
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

const login = (state: GcloudState): Promise<number> => Bun.write(stateFile, state);
const statusOf = (id: string): Promise<DeployStatusResponse> => read(DEPLOY_API.status(id));
const runsOf = async (id: string): Promise<DeployRun[]> => (await read<DeployRunsResponse>(DEPLOY_API.runs(id))).runs;
const stateOf = ({ folder }: Project): Promise<string | null> => readFile(join(folder, "deploy", "simulated-state.json"), "utf8").catch(() => null);

async function answerOf(res: Response): Promise<Refusal> {
  const { error, code } = (await res.json()) as { error: string; code?: string };
  return { status: res.status, ...(code === undefined ? {} : { code }), error };
}

const start = (id: string, body: object): Promise<Response> => send(DEPLOY_API.start(id), "POST", body);
const approve = (id: string, runId: string): Promise<Response> => send(DEPLOY_API.approve(id, runId), "POST", {});

async function saveSettings(id: string, gcp: typeof TARGET | null, reviewPlan: boolean): Promise<void> {
  const saved = await send(DEPLOY_API.settings(id), "PUT", { profile: "default", region: "us-east-1", reviewPlan, gcp });
  if (!saved.ok) throw new Error(await saved.text());
}

async function project(name: string, nodes: Diagram["nodes"], gcp: typeof TARGET | null, reviewPlan = false): Promise<Project> {
  const created = await send(API.projects, "POST", { name });
  const { id, folder } = (await created.json()) as Project;
  const drawn = await send(API.diagram(id), "PUT", { ...emptyWorkspace(), nodes });
  if (!drawn.ok) throw new Error(await drawn.text());
  await saveSettings(id, gcp, reviewPlan);
  return { id, folder };
}

const stopped = (id: string): Promise<DeployStatusResponse> =>
  until("the run to stop", async () => {
    const status = await statusOf(id);
    return status.run?.status === "running" ? null : status;
  });

async function inReview(name: string, nodes: Diagram["nodes"]): Promise<Project & { runId: string }> {
  const created = await project(name, nodes, TARGET, true);
  expect((await start(created.id, { kind: "deploy", gcp: GCP })).status).toBe(202);
  const { run, busy } = await stopped(created.id);
  expect(run?.status).toBe("review");
  expect(busy).toBe(true);
  return { ...created, runId: run?.id ?? "" };
}

/** Everything a refusal must leave as it was. The settings are left out, since some cases change them on purpose. */
async function traceOf(shop: Project, runId: string) {
  const { run, deployment, busy } = await statusOf(shop.id);
  const log = await read<DeployRunLogResponse>(DEPLOY_API.runLog(shop.id, runId));
  return { run, deployment, busy, runs: await runsOf(shop.id), log, state: await stateOf(shop) };
}

async function expectNothingStarted(shop: Project): Promise<void> {
  expect(await statusOf(shop.id)).toMatchObject({ run: null, deployment: null, busy: false });
  expect(await runsOf(shop.id)).toEqual([]);
  expect(existsSync(join(shop.folder, "deploy", "runs"))).toBe(false);
  expect(await stateOf(shop)).toBeNull();
}

beforeAll(async () => {
  const dir = await tempDir();
  stateFile = join(dir, "gcloud-state");
  current = await serve(dir, { BIFROST_SIMULATED_GCLOUD_FILE: stateFile });
}, 60_000);

afterAll(async () => {
  await Promise.all([...servers].map(stop));
  await Promise.all(dirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("a refused start on the simulated cloud", () => {
  test("each state of the login has its answer and starts nothing", async () => {
    const shop = await project("Login", [node("r", "cloudRun", "Api")], TARGET);
    for (const [state, refusal] of REFUSALS) {
      await login(state);
      expect(await answerOf(await start(shop.id, { kind: "deploy", gcp: GCP }))).toEqual(refusal);
      await expectNothingStarted(shop);
    }
  }, 30_000);

  test("a missing target, confirmation or domain starts nothing", async () => {
    await login("ready");
    const untargeted = await project("No target", [node("r", "cloudRun", "Api")], null);
    expect(await answerOf(await start(untargeted.id, { kind: "deploy", gcp: GCP }))).toEqual(TARGET_MISSING);
    await expectNothingStarted(untargeted);

    const unconfirmed = await project("No confirmation", [node("r", "cloudRun", "Api")], TARGET);
    expect(await answerOf(await start(unconfirmed.id, { kind: "deploy" }))).toEqual(GCP_REQUIRED);
    await expectNothingStarted(unconfirmed);

    const undomained = await project("No domain", [node("lb", "cloudLoadBalancing", "Front")], TARGET);
    const { warnings } = await read<TerraformResponse>(API.terraform(undomained.id));
    expect(warnings.find((w) => w.message === NO_DOMAIN)?.blocksDeploy).toBe(true);
    expect(await answerOf(await start(undomained.id, { kind: "deploy", gcp: GCP }))).toEqual({ status: 400, error: `Cannot deploy: ${NO_DOMAIN}` });
    await expectNothingStarted(undomained);
  }, 30_000);

  test("with both clouds, a refusal starts nothing in either", async () => {
    await login("ready");
    const both = await project("Both", [node("f", "lambda", "Worker"), node("r", "cloudRun", "Api")], TARGET);
    expect(await answerOf(await start(both.id, { kind: "deploy", gcp: GCP }))).toEqual({
      status: 400,
      error: "account must be the confirmed 12-digit AWS account id",
    });
    await expectNothingStarted(both);
    expect(await answerOf(await start(both.id, { kind: "deploy", account: AWS_ACCOUNT }))).toEqual(GCP_REQUIRED);
    await expectNothingStarted(both);
    for (const [state, refusal] of REFUSALS) {
      await login(state);
      expect(await answerOf(await start(both.id, { kind: "deploy", account: AWS_ACCOUNT, gcp: GCP }))).toEqual(refusal);
      await expectNothingStarted(both);
    }
  }, 30_000);

  test("a refused destroy keeps every resource, and it can still be destroyed", async () => {
    await login("ready");
    const shop = await project("Destroy", [node("t", "pubsub", "Orders")], TARGET);
    expect((await start(shop.id, { kind: "deploy", gcp: GCP })).status).toBe(202);
    const { run, deployment } = await stopped(shop.id);
    expect(run?.status).toBe("succeeded");
    expect(deployment?.resources.length).toBeGreaterThan(0);
    const before = await traceOf(shop, run?.id ?? "");
    const destroy = { kind: "destroy", confirm: "destroy" };

    expect(await answerOf(await start(shop.id, destroy))).toEqual(GCP_REQUIRED);
    expect(await traceOf(shop, run?.id ?? "")).toEqual(before);
    for (const [state, refusal] of REFUSALS) {
      await login(state);
      expect(await answerOf(await start(shop.id, { ...destroy, gcp: GCP }))).toEqual(refusal);
      expect(await traceOf(shop, run?.id ?? "")).toEqual(before);
    }

    await login("ready");
    expect((await start(shop.id, { ...destroy, gcp: GCP })).status).toBe(202);
    const after = await stopped(shop.id);
    expect(after.run?.status).toBe("succeeded");
    expect(after.deployment?.resources).toEqual([]);
  }, 90_000);
});

describe("a refused approval on the simulated cloud", () => {
  test("each state of the login leaves the review untouched, and it can still be approved", async () => {
    await login("ready");
    const shop = await inReview("Review", [node("r", "cloudRun", "Api")]);
    const before = await traceOf(shop, shop.runId);
    expect(before.state).toBeNull();
    for (const [state, refusal] of REFUSALS) {
      await login(state);
      expect(await answerOf(await approve(shop.id, shop.runId))).toEqual(refusal);
      expect(await traceOf(shop, shop.runId)).toEqual(before);
    }

    await login("ready");
    expect((await approve(shop.id, shop.runId)).status).toBe(202);
    expect((await stopped(shop.id)).run?.status).toBe("succeeded");
  }, 90_000);

  test("a target changed or cleared during the review is refused until it is restored", async () => {
    await login("ready");
    const shop = await inReview("Retarget", [node("t", "pubsub", "Orders")]);
    const before = await traceOf(shop, shop.runId);
    const changed = (project: string, region: string): Refusal => ({
      status: 409,
      error: `You confirmed simulated@example.com, sandbox-project, us-central1, but the current target is simulated@example.com, ${project}, ${region}. Review it and confirm again.`,
    });
    const cases: ReadonlyArray<[typeof TARGET | null, Refusal]> = [
      [{ ...TARGET, project: "simulated-project" }, changed("simulated-project", "us-central1")],
      [{ ...TARGET, region: "us-east1" }, changed("sandbox-project", "us-east1")],
      [null, TARGET_MISSING],
    ];
    for (const [target, refusal] of cases) {
      await saveSettings(shop.id, target, true);
      expect(await answerOf(await approve(shop.id, shop.runId))).toEqual(refusal);
      expect(await traceOf(shop, shop.runId)).toEqual(before);
    }

    await saveSettings(shop.id, TARGET, true);
    expect((await approve(shop.id, shop.runId)).status).toBe(202);
    expect((await stopped(shop.id)).run?.status).toBe("succeeded");
  }, 90_000);

  test("a review survives a restart, and a lost login still refuses its approval", async () => {
    const shared = current;
    const dir = await tempDir();
    try {
      current = await serve(dir, {});
      const shop = await project("Restart", [node("t", "pubsub", "Orders")], TARGET, true);
      expect((await start(shop.id, { kind: "deploy", gcp: GCP })).status).toBe(202);
      const review = await until("the review", async () => {
        const { run } = await statusOf(shop.id);
        return run?.status === "running" ? null : run;
      }, 0);
      await stop(current.child);
      expect(review.status).toBe("review");

      current = await serve(dir, { BIFROST_SIMULATED_GCLOUD: "logged-out" });
      const before = await traceOf(shop, review.id);
      expect(before.run).toEqual(review);
      expect(before.busy).toBe(true);
      expect(before.log.lines.at(-1)?.text).toContain("waiting for your review");
      const refusal = REFUSALS.find(([state]) => state === "logged-out")?.[1];
      expect(await answerOf(await approve(shop.id, review.id))).toEqual(refusal as Refusal);
      expect(await traceOf(shop, review.id)).toEqual(before);
    } finally {
      if (current !== shared && servers.has(current.child)) await stop(current.child);
      current = shared;
    }
  }, 90_000);
});
