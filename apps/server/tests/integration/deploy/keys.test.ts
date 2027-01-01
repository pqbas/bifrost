import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Diagram } from "@bifrost/shared";
import { FileDeployWorkspace } from "../../../src/features/deploy/adapters/workspace.js";
import { SimulatedSecrets } from "../../../src/features/deploy/adapters/simulated-secrets.js";
import { DeployService } from "../../../src/features/deploy/services/deploy-service.js";
import { createProject } from "../../../src/features/projects/service.js";
import { InvalidInput } from "../../../src/shared/errors.js";
import { FileUnitOfWork } from "../../../src/storage/uow.js";
import { FakeAws, ScriptedTerraform } from "../../deploy-fakes.js";
import { MemoryKeyStore } from "../../fakes.js";
import { edge, emptyWorkspace, node } from "../../fixtures.js";

const ACCOUNT = "111111111111";
const SECRET = "sk-live-do-not-leak-1234";

let dir = "";
let uow: FileUnitOfWork;
let terraform: ScriptedTerraform;
let keys: MemoryKeyStore;
let secrets: SimulatedSecrets;
let deploy: DeployService;
let projectId = "";
let folder = "";

const chat = (): Diagram => ({ ...emptyWorkspace(), name: "Chat", nodes: [node("f", "lambda", "Chat"), node("x", "externalService")], edges: [edge("f", "x")] });

async function filesUnder(root: string): Promise<string> {
  const names = await readdir(root, { recursive: true, withFileTypes: true });
  const texts = await Promise.all(names.filter((d) => d.isFile()).map((d) => readFile(join(d.parentPath, d.name), "utf8").catch(() => "")));
  return texts.join("\n");
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "bifrost-deploy-keys-"));
  uow = new FileUnitOfWork(join(dir, "projects"));
  terraform = new ScriptedTerraform();
  keys = new MemoryKeyStore();
  secrets = new SimulatedSecrets();
  deploy = new DeployService({ uow, workspace: new FileDeployWorkspace(), runner: terraform, aws: new FakeAws(), keys, secrets });
  const project = await createProject(uow, "Chat");
  projectId = project.id;
  folder = project.folder;
  await uow.run((tx) => tx.diagrams.update(projectId, chat()));
});

afterEach(async () => {
  await deploy.shutdown();
  await rm(dir, { recursive: true, force: true });
});

describe("deploy with external services", () => {
  test("does not start while a key is missing", async () => {
    await expect(deploy.start(projectId, "deploy", ACCOUNT)).rejects.toThrow(InvalidInput);
    await expect(deploy.start(projectId, "deploy", ACCOUNT)).rejects.toThrow("Add the OpenAI API key");
    expect(terraform.calls).toEqual([]);
  });

  test("a key saved for another service never counts for the block", async () => {
    await keys.write({ projectId, nodeId: "x", service: "stripe" }, SECRET);
    await expect(deploy.start(projectId, "deploy", ACCOUNT)).rejects.toThrow("Add the OpenAI API key");
  });

  test("puts the key into the secret after apply, without it ever touching Terraform, logs or the project folder", async () => {
    await keys.write({ projectId, nodeId: "x", service: "openai" }, SECRET);
    await deploy.start(projectId, "deploy", ACCOUNT);
    await deploy.idle(projectId);
    const { run } = await deploy.status(projectId);
    expect(run?.status).toBe("succeeded");
    expect(run?.steps.map((s) => s.id)).toEqual(["prepare", "init", "validate", "plan", "apply", "outputs", "keys"]);
    expect([...secrets.stored.entries()]).toEqual([["sim-openai_secret_arn", 1]]);
    expect(JSON.stringify(run)).not.toContain(SECRET);
    expect(JSON.stringify(await deploy.log(projectId))).not.toContain(SECRET);
    expect(terraform.calls.some((c) => Object.values(c.files).some((f) => f.includes(SECRET)))).toBe(false);
    expect(await filesUnder(folder)).not.toContain(SECRET);
  });

  test("puts the key again when the plan has no changes, so a replaced key reaches AWS", async () => {
    await keys.write({ projectId, nodeId: "x", service: "openai" }, SECRET);
    await deploy.start(projectId, "deploy", ACCOUNT);
    await deploy.idle(projectId);
    await keys.write({ projectId, nodeId: "x", service: "openai" }, "sk-rotated");
    await deploy.start(projectId, "deploy", ACCOUNT);
    await deploy.idle(projectId);
    const { run } = await deploy.status(projectId);
    expect(run?.status).toBe("succeeded");
    expect(Object.fromEntries(run?.steps.map((s) => [s.id, s.status]) ?? [])).toMatchObject({ apply: "skipped", keys: "succeeded" });
    expect(secrets.stored.get("sim-openai_secret_arn")).toBe(2);
  });

  test("destroy never needs the keys", async () => {
    await keys.write({ projectId, nodeId: "x", service: "openai" }, SECRET);
    await deploy.start(projectId, "deploy", ACCOUNT);
    await deploy.idle(projectId);
    await keys.forget(projectId);
    await deploy.start(projectId, "destroy", ACCOUNT);
    await deploy.idle(projectId);
    const { run } = await deploy.status(projectId);
    expect(run?.status).toBe("succeeded");
    expect(run?.steps.map((s) => s.id)).not.toContain("keys");
  });
});
