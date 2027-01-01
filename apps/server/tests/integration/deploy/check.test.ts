import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DeployStatusResponse, ErrorResponse, ProjectListResponse } from "@bifrost/shared";
import { DeployStateFootprints } from "../../../src/features/deploy/adapters/project-deployments.js";
import { SimulatedCloud } from "../../../src/features/deploy/adapters/simulated-cloud.js";
import { SimulatedTerraform } from "../../../src/features/deploy/adapters/simulated-terraform.js";
import { FileDeployWorkspace } from "../../../src/features/deploy/adapters/workspace.js";
import { simulatedReaders } from "../../../src/features/deploy/check/adapters/simulated-reader.js";
import { SimulatedTrackedState } from "../../../src/features/deploy/check/adapters/simulated-state.js";
import { DeployService } from "../../../src/features/deploy/services/deploy-service.js";
import { createProject } from "../../../src/features/projects/service.js";
import { createApp } from "../../../src/main.js";
import { FileUnitOfWork } from "../../../src/storage/uow.js";
import { FakeAws, FakeGoogle } from "../../deploy-fakes.js";
import { emptyWorkspace, node } from "../../fixtures.js";

const ACCOUNT = "111111111111";
const EVERY_SECONDS = 0.05;

interface CloudFile {
  access?: Record<string, string>;
  projects: Record<string, { address: string; type: string; name: string; changed?: boolean }[]>;
}

let dir = "";
let folder = "";
let projectId = "";
let cloudFile = "";
let uow: FileUnitOfWork;
let deploy: DeployService;
let app: ReturnType<typeof createApp>;

const url = (path = ""): string => `/api/projects/${projectId}/deploy${path}`;
const post = (path: string, body: unknown = {}) => app.request(url(path), { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
const status = async (): Promise<DeployStatusResponse> => (await (await app.request(url())).json()) as DeployStatusResponse;
const readCloud = async (): Promise<CloudFile> => JSON.parse(await readFile(cloudFile, "utf8")) as CloudFile;
const changeCloud = async (change: (cloud: CloudFile) => void): Promise<void> => {
  const cloud = await readCloud();
  change(cloud);
  await writeFile(cloudFile, JSON.stringify(cloud));
};
const setAccess = (aws: string) => changeCloud((cloud) => (cloud.access = { aws }));

async function until(done: (s: DeployStatusResponse) => boolean): Promise<DeployStatusResponse> {
  for (let tries = 0; tries < 400; tries++) {
    const current = await status();
    if (done(current)) return current;
    await Bun.sleep(5);
  }
  throw new Error(`never happened: ${JSON.stringify((await status()).sync)}`);
}

const checked = () => until((s) => !s.sync.checking && !s.busy);

async function deployed(): Promise<DeployStatusResponse> {
  await deploy.start(projectId, "deploy", ACCOUNT);
  await deploy.idle(projectId);
  return checked();
}

async function check(): Promise<DeployStatusResponse> {
  expect((await post("/check")).status).toBe(202);
  return checked();
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "bifrost-check-"));
  cloudFile = join(dir, "cloud.json");
  uow = new FileUnitOfWork(join(dir, "projects"));
  const workspace = new FileDeployWorkspace();
  const cloud = new SimulatedCloud(cloudFile);
  const google = new FakeGoogle();
  const state = new SimulatedTrackedState();
  deploy = new DeployService({
    uow,
    workspace,
    runner: new SimulatedTerraform(0, undefined, cloud),
    aws: new FakeAws(),
    google,
    cloudReaders: simulatedReaders(cloud, google, { aws: "aws", gcloud: "gcloud" }),
    trackedState: state,
    recordedState: state,
    checkSeconds: EVERY_SECONDS,
  });
  const deployments = new DeployStateFootprints(workspace, (id) => deploy.isBusy(id), {
    lastRun: (project) => deploy.lastRunOf(project),
    sync: (project, diagram) => deploy.syncOf(project, diagram),
    stack: (project, diagram) => deploy.stackOf(project, diagram),
    withoutChecks: (id, work) => deploy.withoutChecks(id, work),
  }, state);
  app = createApp(uow, { log: false, deploy, deployments });
  const project = await createProject(uow, "Shop");
  projectId = project.id;
  folder = project.folder;
  await uow.run((tx) => tx.diagrams.update(projectId, { ...emptyWorkspace(), nodes: [node("q", "sqs", "Orders"), node("t", "dynamodb", "Items")] }));
});

afterEach(async () => {
  await deploy.shutdown();
  await rm(dir, { recursive: true, force: true });
});

describe("answers of the check endpoint", () => {
  test("a project that never deployed is not checked", async () => {
    const res = await post("/check");
    expect(res.status).toBe(200);
    expect(((await res.json()) as DeployStatusResponse).sync).toMatchObject({ state: "not_deployed", checking: false, clouds: [] });
  });

  test("an unknown project is a 404", async () => {
    projectId = "nothing";
    expect((await post("/check")).status).toBe(404);
  });

  test("a second request joins the check in progress", async () => {
    await deployed();
    await setAccess("wait");
    const first = (await (await post("/check")).json()) as DeployStatusResponse;
    expect(first.sync.checking).toBe(true);
    const second = await post("/check");
    expect(second.status).toBe(202);
    expect(((await second.json()) as DeployStatusResponse).busy).toBe(false);
  });

  test("a run in progress is a 409", async () => {
    await deploy.start(projectId, "deploy", ACCOUNT);
    const res = await post("/check");
    expect(res.status).toBe(409);
    expect((await res.json()) as ErrorResponse).toMatchObject({ code: "run_in_progress", error: "A run is in progress. The cloud will be checked when it ends." });
    await deploy.idle(projectId);
  });
});

describe("result of a check", () => {
  test("a deploy leaves everything synced, also in the list", async () => {
    const { sync } = await deployed();
    expect(sync.state).toBe("synced");
    expect(sync.blocks.map((b) => b.state)).toEqual(["synced", "synced"]);
    const { projects } = (await (await app.request("/api/projects")).json()) as ProjectListResponse;
    const { blocks: _blocks, others: _others, ...summary } = sync;
    expect(projects[0]?.sync).toEqual(summary);
  });

  test("finds what was deleted and changed, and the next deploy repairs it", async () => {
    await deployed();
    await changeCloud((cloud) => {
      const own = cloud.projects[projectId] ?? [];
      cloud.projects[projectId] = own.filter((r) => r.type !== "aws_dynamodb_table").map((r) => ({ ...r, changed: r.type === "aws_sqs_queue" }));
    });
    const { sync } = await check();
    expect(sync.blocks.map((b) => b.state)).toEqual(["differs", "missing"]);
    expect((await deployed()).sync.state).toBe("synced");
  });

  test("a failed cloud keeps the time of its last answer", async () => {
    const before = (await deployed()).sync.checkedAt;
    await setAccess("logged-out");
    const { sync } = await check();
    expect(sync).toMatchObject({ state: null, checkedAt: before });
    expect(sync.clouds[0]?.error?.code).toBe("login_required");
  });

  test("a destroy leaves every block not deployed", async () => {
    await deployed();
    await deploy.start(projectId, "destroy", ACCOUNT);
    await deploy.idle(projectId);
    const { sync } = await checked();
    expect(sync.blocks.map((b) => b.state)).toEqual(["not_deployed", "not_deployed"]);
    expect(sync.state).toBe("not_deployed");
  });

  test("changes nothing but its own result", async () => {
    await deployed();
    const contents = async (): Promise<Record<string, string>> => {
      const files = (await readdir(folder, { recursive: true, withFileTypes: true })).filter((f) => f.isFile());
      const entries = await Promise.all(files.map(async (f) => [join(f.parentPath, f.name), await readFile(join(f.parentPath, f.name), "utf8")] as const));
      return Object.fromEntries(entries.filter(([, content]) => !content.includes('"attemptedAt"')));
    };
    const before = await contents();
    const cloud = await readFile(cloudFile, "utf8");
    await check();
    expect(await contents()).toEqual(before);
    expect(await readFile(cloudFile, "utf8")).toBe(cloud);
  });
});

describe("checks and other operations", () => {
  const waiting = async (): Promise<void> => {
    await deployed();
    await setAccess("wait");
    await post("/check");
    expect((await status()).sync.checking).toBe(true);
  };

  test("a deploy cancels the check and goes on", async () => {
    await waiting();
    await deploy.start(projectId, "deploy", ACCOUNT);
    await deploy.idle(projectId);
    expect((await status()).run?.status).toBe("succeeded");
  });

  test("deleting the project cancels it", async () => {
    await waiting();
    let checking = true;
    await deploy.withoutChecks(projectId, async () => {
      checking = (await status()).sync.checking;
    });
    expect(checking).toBe(false);
  });

  test("changing the settings cancels it and starts another one", async () => {
    await waiting();
    await setAccess("ready");
    await deploy.updateSettings(projectId, { profile: "sandbox", region: "us-east-1", reviewPlan: false });
    expect((await checked()).sync.state).toBe("synced");
  });

  test("an open project is checked again by itself", async () => {
    await deployed();
    const events = new AbortController();
    const res = await app.request(url("/events"), { signal: events.signal });
    const reader = res.body?.getReader();
    const first = (await until((s) => s.sync.clouds[0]?.attemptedAt != null)).sync.clouds[0]?.attemptedAt;
    await until((s) => (s.sync.clouds[0]?.attemptedAt ?? "") > (first ?? ""));
    await reader?.cancel();
    events.abort();
  });
});
