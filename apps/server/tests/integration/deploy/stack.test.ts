import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ProjectListResponse, ProjectStack, ProjectSummaryResponse } from "@bifrost/shared";
import { DeployStateFootprints } from "../../../src/features/deploy/adapters/project-deployments.js";
import { SimulatedCloud } from "../../../src/features/deploy/adapters/simulated-cloud.js";
import { SimulatedTerraform } from "../../../src/features/deploy/adapters/simulated-terraform.js";
import { FileDeployWorkspace } from "../../../src/features/deploy/adapters/workspace.js";
import { SimulatedTrackedState } from "../../../src/features/deploy/check/adapters/simulated-state.js";
import { DeployService } from "../../../src/features/deploy/services/deploy-service.js";
import { createProject } from "../../../src/features/projects/service.js";
import { createApp } from "../../../src/main.js";
import { FileUnitOfWork } from "../../../src/storage/uow.js";
import { FakeAws } from "../../deploy-fakes.js";
import { emptyWorkspace, node } from "../../fixtures.js";

const ACCOUNT = "111111111111";
const QUEUE = "aws_sqs_queue.orders";

let dir = "";
let folder = "";
let projectId = "";
let cloudFile = "";
let uow: FileUnitOfWork;
let deploy: DeployService;
let app: ReturnType<typeof createApp>;

function startServer(): void {
  const workspace = new FileDeployWorkspace();
  const state = new SimulatedTrackedState();
  deploy = new DeployService({
    uow,
    workspace,
    runner: new SimulatedTerraform(0, undefined, new SimulatedCloud(cloudFile)),
    aws: new FakeAws(),
    trackedState: state,
    recordedState: state,
  });
  const answers = {
    lastRun: deploy.lastRunOf.bind(deploy),
    sync: deploy.syncOf.bind(deploy),
    stack: deploy.stackOf.bind(deploy),
    withoutChecks: deploy.withoutChecks.bind(deploy),
  };
  app = createApp(uow, { log: false, deploy, deployments: new DeployStateFootprints(workspace, (id) => deploy.isBusy(id), answers, state) });
}

async function simulate(faults: Record<string, unknown>): Promise<void> {
  const { projects } = JSON.parse(await readFile(cloudFile, "utf8").catch(() => "{}")) as { projects?: unknown };
  await writeFile(cloudFile, JSON.stringify({ ...(projects ? { projects } : {}), ...faults }));
}

async function run(kind: "deploy" | "destroy"): Promise<void> {
  await deploy.start(projectId, kind, ACCOUNT);
  await deploy.idle(projectId);
}

const opened = async (): Promise<ProjectStack> => (await deploy.status(projectId)).stack;
async function listed(): Promise<ProjectSummaryResponse> {
  const { projects } = (await (await app.request("/api/projects")).json()) as ProjectListResponse;
  const [project] = projects;
  if (!project) throw new Error("the project is not in the list");
  return project;
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "bifrost-stack-"));
  cloudFile = join(dir, "cloud.json");
  uow = new FileUnitOfWork(join(dir, "projects"));
  startServer();
  ({ id: projectId, folder } = await createProject(uow, "Shop"));
  await uow.run((tx) => tx.diagrams.update(projectId, { ...emptyWorkspace(), nodes: [node("q", "sqs", "Orders"), node("t", "dynamodb", "Items")] }));
});

afterEach(async () => {
  await deploy.shutdown();
  await rm(dir, { recursive: true, force: true });
});

test("a partial deploy is the same in the status and the list, also after a restart and before opening it", async () => {
  await simulate({ failCreate: [QUEUE] });
  await run("deploy");
  const stack = await opened();
  expect(stack).toMatchObject({
    state: "partially_deployed",
    run: { kind: "deploy", status: "failed" },
    missing: { known: true, resources: [{ address: QUEUE, action: "create", blocks: [{ nodeId: "q", name: "Orders" }] }], steps: [] },
  });
  expect(stack.resources).toBeGreaterThan(0);
  expect((await listed()).stack).toEqual(stack);
  startServer();
  const project = await listed();
  expect(project.stack).toEqual(stack);
  expect(project.cloud.resources).toBe(stack.resources);
  expect(await opened()).toEqual(stack);
});

test("any number of runs that fail in the plan keep the state and the run that decides it", async () => {
  await simulate({ failCreate: [QUEUE] });
  await run("deploy");
  const stack = await opened();
  await simulate({ failPlan: true });
  for (let i = 0; i < 10; i++) await run("deploy");
  startServer();
  expect((await listed()).stack).toEqual(stack);
  expect((await listed()).lastRun?.status).toBe("failed");
  expect(await readdir(join(folder, "deploy", "runs"))).toHaveLength(9);
  await simulate({});
  await run("deploy");
  expect(await opened()).toMatchObject({ state: "deployed", missing: { known: true, resources: [], steps: [] } });
});

test("a run of an older version that was left applying reads the same before and after opening it", async () => {
  await simulate({ failCreate: [QUEUE] });
  await run("deploy");
  const { missing, run: decided } = await opened();
  const file = join(folder, "deploy", "runs", decided?.id ?? "", "run.json");
  const { steps: _steps, ...saved } = JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;
  const old = JSON.stringify({ ...saved, status: "applying" });
  await writeFile(file, old);
  startServer();
  const first = (await listed()).stack;
  expect(first).toMatchObject({ state: "partially_deployed", run: { status: "failed" }, missing });
  expect(await opened()).toEqual(first);
  expect((await listed()).stack).toEqual(first);
  expect(await readFile(file, "utf8")).toBe(old);
});

test("a run that can't be read makes a complete project partial without failing", async () => {
  await run("deploy");
  expect((await opened()).state).toBe("deployed");
  const { run: decided } = await opened();
  await writeFile(join(folder, "deploy", "runs", decided?.id ?? "", "run.json"), "{");
  startServer();
  expect((await listed()).stack).toMatchObject({ state: "partially_deployed", run: null, missing: { known: false } });
  expect((await listed()).lastRun).toBeNull();
});

test("a destroy that fails on one resource leaves it in the cloud and in the state", async () => {
  await run("deploy");
  await simulate({ failDelete: [QUEUE] });
  await run("destroy");
  expect(await opened()).toMatchObject({ state: "partially_deployed", resources: 1, run: { kind: "destroy" }, missing: { resources: [{ address: QUEUE, action: "delete" }] } });
  expect((await new SimulatedCloud(cloudFile).resources(projectId))?.map((r) => r.type)).toEqual(["aws_sqs_queue"]);
  await simulate({});
  await run("destroy");
  expect(await opened()).toMatchObject({ state: "not_deployed", resources: 0, run: { kind: "destroy", status: "succeeded" } });
});
