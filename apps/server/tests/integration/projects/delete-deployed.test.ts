import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEPLOY_API, type ErrorResponse, type ProjectListResponse, type ProjectSummaryResponse } from "@bifrost/shared";
import { DeployStateFootprints, countStateResources } from "../../../src/features/deploy/adapters/project-deployments.js";
import { SimulatedAws } from "../../../src/features/deploy/adapters/simulated-cloud.js";
import { FileDeployWorkspace } from "../../../src/features/deploy/adapters/workspace.js";
import { DeployService } from "../../../src/features/deploy/services/deploy-service.js";
import { createProject } from "../../../src/features/projects/service.js";
import { createApp } from "../../../src/main.js";
import { FileUnitOfWork } from "../../../src/storage/uow.js";
import { ScriptedTerraform, fakeGenerate } from "../../deploy-fakes.js";
import { orderPipeline } from "../../fixtures.js";

let dir = "";
let root = "";
let terraform: ScriptedTerraform;
let deploy: DeployService;
let app: ReturnType<typeof createApp>;
let id = "";

const post = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const remove = (projectId: string, confirm?: string) =>
  app.request(`/api/projects/${projectId}${confirm === undefined ? "" : `?confirm=${encodeURIComponent(confirm)}`}`, { method: "DELETE" });
const summaryOf = async (projectId: string): Promise<ProjectSummaryResponse | undefined> =>
  ((await (await app.request("/api/projects")).json()) as ProjectListResponse).projects.find((p) => p.id === projectId);

async function applyAll(): Promise<void> {
  expect((await app.request(DEPLOY_API.start(id), post({ kind: "deploy", account: "123456789012" }))).status).toBe(202);
  await deploy.idle(id);
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "bifrost-delete-deployed-"));
  root = join(dir, "projects");
  const uow = new FileUnitOfWork(root);
  const workspace = new FileDeployWorkspace();
  terraform = new ScriptedTerraform();
  deploy = new DeployService({ uow, workspace, runner: terraform, aws: new SimulatedAws(), simulated: true, generate: fakeGenerate });
  app = createApp(uow, { log: false, projectsRoot: root, deploy, deployments: new DeployStateFootprints(workspace, (p) => deploy.isBusy(p)) });
  id = (await createProject(uow, "Orders")).id;
  await uow.run((tx) => tx.diagrams.update(id, orderPipeline()));
});

afterEach(async () => {
  await deploy.shutdown();
  await rm(dir, { recursive: true, force: true });
});

describe("deleting a deployed project over HTTP", () => {
  test("a project that was never deployed reports no footprint and deletes at once", async () => {
    expect((await summaryOf(id))?.cloud).toEqual({ resources: 0, account: null, region: null, busy: false });
    expect((await remove(id)).status).toBe(204);
    expect(await readdir(join(root, ".trash"))).toHaveLength(1);
  });

  test("a deployed project shows its footprint, refuses a plain delete and accepts the typed name", async () => {
    await applyAll();
    const cloud = (await summaryOf(id))?.cloud;
    expect(cloud?.resources).toBeGreaterThan(0);
    expect(cloud).toMatchObject({ account: "123456789012", region: "us-east-1", busy: false });

    const refused = await remove(id);
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as ErrorResponse).error).toContain(`${cloud?.resources} recursos desplegados`);
    expect((await remove(id, "orders")).status).toBe(409);
    expect(await summaryOf(id)).toBeDefined();

    expect((await remove(id, "Orders")).status).toBe(204);
    expect(await summaryOf(id)).toBeUndefined();
  });

  test("deleting is refused while a deploy operation runs", async () => {
    const gate = terraform.hold("plan");
    expect((await app.request(DEPLOY_API.start(id), post({ kind: "deploy", account: "123456789012" }))).status).toBe(202);
    await gate.reached;
    expect((await summaryOf(id))?.cloud.busy).toBe(true);
    const refused = await remove(id, "Orders");
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as ErrorResponse).error).toContain("operación de despliegue en curso");
    gate.release();
    await deploy.idle(id);
    expect((await remove(id, "Orders")).status).toBe(204);
  });

  test("a terraform state with resources counts even without deployment.json", async () => {
    const folder = (await summaryOf(id))?.folder ?? "";
    await mkdir(join(folder, "deploy"), { recursive: true });
    const state = {
      resources: [
        { mode: "managed", type: "aws_sqs_queue", name: "q", instances: [{}] },
        { mode: "managed", type: "aws_lambda_function", name: "f", instances: [{}, {}] },
        { mode: "data", type: "aws_vpc", name: "default", instances: [{}] },
      ],
    };
    await Bun.write(join(folder, "deploy", "terraform.tfstate"), JSON.stringify(state));
    await Bun.write(join(folder, "deploy", "settings.json"), JSON.stringify({ profile: "default", region: "eu-west-1" }));
    expect((await summaryOf(id))?.cloud).toEqual({ resources: 3, account: null, region: "eu-west-1", busy: false });
    expect(countStateResources({ resources: [] })).toBe(0);
    expect(countStateResources("garbage")).toBe(0);
  });
});
