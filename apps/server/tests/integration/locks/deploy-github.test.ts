import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEPLOY_API, GITHUB_API, type ErrorResponse } from "@bifrost/shared";
import { SimulatedAws } from "../../../src/features/deploy/aws/adapters/simulated.js";
import { SimulatedTerraform } from "../../../src/features/deploy/adapters/simulated-terraform.js";
import { FileDeployWorkspace } from "../../../src/features/deploy/adapters/workspace.js";
import { DeployService } from "../../../src/features/deploy/services/deploy-service.js";
import { GitCli } from "../../../src/features/github/adapters/git-cli.js";
import { SimulatedGitHub } from "../../../src/features/github/adapters/simulated-github.js";
import { createProject } from "../../../src/features/projects/service.js";
import { createApp } from "../../../src/main.js";
import { ProjectLocks } from "../../../src/shared/project-locks.js";
import { FileUnitOfWork } from "../../../src/storage/uow.js";
import { fakeGenerate } from "../../deploy-fakes.js";
import { orderPipeline } from "../../fixtures.js";
import { isolatedGitEnv } from "../github/helpers.js";

const ACCOUNT = "123456789012";
const post = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

let dir = "";
let locks: ProjectLocks;
let deploy: DeployService;
let app: ReturnType<typeof createApp>;
let id = "";

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "bifrost-locks-"));
  const env = await isolatedGitEnv(dir);
  const uow = new FileUnitOfWork(join(dir, "projects"));
  locks = new ProjectLocks();
  deploy = new DeployService({ uow, workspace: new FileDeployWorkspace(), locks, runner: new SimulatedTerraform(60), aws: new SimulatedAws(), simulated: true, generate: fakeGenerate });
  const host = new SimulatedGitHub({ root: join(dir, "remotes"), login: "maria-dev", orgs: [] });
  app = createApp(uow, { log: false, deploy, locks, github: { git: new GitCli({ env }), host } });
  id = (await createProject(uow, "Orders")).id;
  await uow.run((tx) => tx.diagrams.update(id, orderPipeline()));
});

afterEach(async () => {
  await deploy.shutdown();
  await rm(dir, { recursive: true, force: true });
});

const errorOf = async (res: Response): Promise<string> => ((await res.json()) as ErrorResponse).error;

describe("one lock per project for deploy and GitHub", () => {
  test("pull and push answer 409 while a deploy runs, and work again after it", async () => {
    expect((await app.request(DEPLOY_API.start(id), post({ kind: "deploy", account: ACCOUNT }))).status).toBe(202);
    for (const route of [GITHUB_API.pull(id), GITHUB_API.push(id)]) {
      const busy = await app.request(route, { method: "POST" });
      expect(busy.status).toBe(409);
      expect(await errorOf(busy)).toMatch(/deploy is in progress/);
    }
    const publish = await app.request(GITHUB_API.publish(id), post({ owner: "maria-dev", name: "orders", visibility: "private" }));
    expect(publish.status).toBe(409);
    await deploy.idle(id);
    const pull = await app.request(GITHUB_API.pull(id), { method: "POST" });
    expect(pull.status).not.toBe(409);
  });

  test("deploy and destroy answer 409 while a GitHub operation runs", async () => {
    let finish = (): void => undefined;
    const github = locks.with(id, "github", () => new Promise<void>((resolve) => (finish = resolve)));
    const busy = await app.request(DEPLOY_API.start(id), post({ kind: "deploy", account: ACCOUNT }));
    expect(busy.status).toBe(409);
    expect(await errorOf(busy)).toMatch(/GitHub operation is in progress/);
    expect(deploy.isBusy(id)).toBe(false);
    finish();
    await github;
    expect((await app.request(DEPLOY_API.start(id), post({ kind: "deploy", account: ACCOUNT }))).status).toBe(202);
    await deploy.idle(id);
  });

  test("other projects are not blocked", async () => {
    const other = (await createProject(new FileUnitOfWork(join(dir, "projects")), "Billing")).id;
    await locks.with(other, "github", async () => {
      expect((await app.request(DEPLOY_API.start(id), post({ kind: "deploy", account: ACCOUNT }))).status).toBe(202);
    });
    await deploy.idle(id);
  });
});
