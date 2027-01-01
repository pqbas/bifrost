import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEPLOY_API, type DeployRun, type DeployRunLogResponse, type DeployRunsResponse, type DeployStatusResponse } from "@bifrost/shared";
import { SimulatedAws } from "../../../src/features/deploy/aws/adapters/simulated.js";
import { SimulatedTerraform } from "../../../src/features/deploy/adapters/simulated-terraform.js";
import { FileDeployWorkspace } from "../../../src/features/deploy/adapters/workspace.js";
import { DeployService } from "../../../src/features/deploy/services/deploy-service.js";
import { createProject } from "../../../src/features/projects/service.js";
import { createApp } from "../../../src/main.js";
import { FileUnitOfWork } from "../../../src/storage/uow.js";
import { fakeGenerate } from "../../deploy-fakes.js";
import { orderPipeline } from "../../fixtures.js";

let dir = "";
let deploy: DeployService;
let app: ReturnType<typeof createApp>;
let id = "";

const post = (body: unknown, method = "POST"): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "bifrost-deploy-api-"));
  const uow = new FileUnitOfWork(join(dir, "projects"));
  deploy = new DeployService({ uow, workspace: new FileDeployWorkspace(), runner: new SimulatedTerraform(0), aws: new SimulatedAws(), simulated: true, generate: fakeGenerate });
  app = createApp(uow, { log: false, deploy });
  id = (await createProject(uow, "Orders")).id;
  await uow.run((tx) => tx.diagrams.update(id, orderPipeline()));
});

afterEach(async () => {
  await deploy.shutdown();
  await rm(dir, { recursive: true, force: true });
});

describe("deploy API", () => {
  test("status, settings, profiles and identity", async () => {
    const status = (await (await app.request(DEPLOY_API.status(id))).json()) as DeployStatusResponse;
    expect(status).toMatchObject({ settings: { profile: "default", region: "us-east-1" }, run: null, deployment: null, busy: false, simulated: true });
    expect((await app.request(DEPLOY_API.settings(id), post({ profile: "sandbox", region: "nope" }, "PUT"))).status).toBe(400);
    expect((await app.request(DEPLOY_API.settings(id), post({ profile: "sandbox", region: "eu-west-1", x: 1 }, "PUT"))).status).toBe(400);
    const saved = (await (await app.request(DEPLOY_API.settings(id), post({ profile: "sandbox", region: "eu-west-1", reviewPlan: true }, "PUT"))).json()) as DeployStatusResponse;
    expect(saved.settings).toEqual({ profile: "sandbox", region: "eu-west-1", gcp: null, reviewPlan: true });
    expect((await app.request(DEPLOY_API.settings(id), post({ profile: "sandbox", region: "eu-west-1", reviewPlan: "yes" }, "PUT"))).status).toBe(400);
    expect(await (await app.request(DEPLOY_API.profiles(id))).json()).toEqual({ profiles: ["default", "sandbox"] });
    expect(await (await app.request(DEPLOY_API.identity(id))).json()).toMatchObject({ account: "123456789012" });
    expect((await app.request(DEPLOY_API.status("missing"))).status).toBe(404);
  });

  test("start, history, run logs and destroy over HTTP", async () => {
    const account = "123456789012";
    expect((await app.request(DEPLOY_API.start(id), post({ kind: "nuke", account }))).status).toBe(400);
    expect((await app.request(DEPLOY_API.start(id), post({ kind: "deploy" }))).status).toBe(400);
    const res = await app.request(DEPLOY_API.start(id), post({ kind: "deploy", account }));
    expect(res.status).toBe(202);
    const run = (await res.json()) as DeployRun;
    expect(run.steps.map((s) => s.id)).toEqual(["prepare", "init", "validate", "plan", "apply", "outputs"]);
    expect((await app.request(DEPLOY_API.start(id), post({ kind: "deploy", account }))).status).toBe(409);
    await deploy.idle(id);
    const after = (await (await app.request(DEPLOY_API.status(id))).json()) as DeployStatusResponse;
    expect(after.run?.status).toBe("succeeded");
    expect(after.deployment?.resources.length).toBeGreaterThan(0);
    expect((await app.request(DEPLOY_API.approve(id, run.id), post({}))).status).toBe(409);

    const history = (await (await app.request(DEPLOY_API.runs(id))).json()) as DeployRunsResponse;
    expect(history.runs.map((r) => r.id)).toEqual([run.id]);
    const log = (await (await app.request(DEPLOY_API.runLog(id, run.id))).json()) as DeployRunLogResponse;
    expect(log.lines.some((l) => l.step === "apply")).toBe(true);
    expect((await app.request(DEPLOY_API.runLog(id, "nope-1"))).status).toBe(404);

    expect((await app.request(DEPLOY_API.start(id), post({ kind: "destroy", account }))).status).toBe(400);
    expect((await app.request(DEPLOY_API.start(id), post({ kind: "destroy", account, confirm: "destroy" }))).status).toBe(202);
    await deploy.idle(id);
    const gone = (await (await app.request(DEPLOY_API.status(id))).json()) as DeployStatusResponse;
    expect(gone.run?.kind).toBe("destroy");
    expect(gone.deployment?.resources).toEqual([]);
  });

  test("the event stream starts with the current status", async () => {
    const controller = new AbortController();
    const res = await app.request(DEPLOY_API.events(id), { signal: controller.signal });
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = res.body?.getReader();
    const first = new TextDecoder().decode((await reader?.read())?.value);
    expect(first).toContain("event: status");
    controller.abort();
    await reader?.cancel();
  });
});
