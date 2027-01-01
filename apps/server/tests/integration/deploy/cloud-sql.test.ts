import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DeployKind, DeployRun, Diagram, GcpIdentity } from "@bifrost/shared";
import { FilePasswordCopies, removeCopyExcept, simulatedCopies, type CopyKind } from "../../../src/features/deploy/google/adapters/password-copies.js";
import { SimulatedCloudSqlPasswords, SimulatedSqlStore, type SimulatedCloudSqlOptions } from "../../../src/features/deploy/google/adapters/simulated-cloud-sql.js";
import { SimulatedSecrets } from "../../../src/features/deploy/adapters/simulated-secrets.js";
import { SimulatedTerraform } from "../../../src/features/deploy/adapters/simulated-terraform.js";
import { FileDeployWorkspace } from "../../../src/features/deploy/adapters/workspace.js";
import { DeployService } from "../../../src/features/deploy/services/deploy-service.js";
import { createProject } from "../../../src/features/projects/service.js";
import { FileUnitOfWork } from "../../../src/storage/uow.js";
import { FakeAws, FakeGoogle } from "../../deploy-fakes.js";
import { MemoryKeyStore } from "../../fakes.js";
import { edge, emptyWorkspace, node } from "../../fixtures.js";

const GCP: GcpIdentity = { account: "ana@example.com", project: "shop-dev", region: "us-central1" };
const SECRET = "sim-orders_password_secret_name";
const LABEL = 'Cloud SQL "Orders" password';
const OLD = "OldPassword";
const LEGACY = ["random_password.orders__password", "google_sql_user.orders", "google_secret_manager_secret_version.orders__password"];

let dir = "";
let folder = "";
let id = "";
let uow: FileUnitOfWork;
let keys: MemoryKeyStore;
let store: SimulatedSqlStore;
let deploy: DeployService;

const database = (): Diagram => ({ ...emptyWorkspace(), nodes: [node("d", "cloudSql", "Orders")] });
const draw = (d: Diagram): Promise<void> => uow.run((tx) => tx.diagrams.update(id, d));

function wire(options: SimulatedCloudSqlOptions = {}, kept: CopyKind[] = []): void {
  deploy = new DeployService({
    uow,
    workspace: new FileDeployWorkspace(),
    runner: new SimulatedTerraform(0, store),
    aws: new FakeAws(),
    google: new FakeGoogle(),
    keys,
    secrets: new SimulatedSecrets(),
    googleSecrets: new SimulatedSecrets(),
    sqlPasswords: new SimulatedCloudSqlPasswords(store, options),
    passwordCopies: new FilePasswordCopies(simulatedCopies, removeCopyExcept(kept)),
  });
}

async function finished(): Promise<DeployRun> {
  await deploy.idle(id);
  const { run } = await deploy.status(id);
  if (!run) throw new Error("no run");
  return run;
}

async function ran(kind: DeployKind = "deploy"): Promise<DeployRun> {
  await deploy.start(id, kind, undefined, GCP);
  return finished();
}

const lines = async (): Promise<string[]> => ((await deploy.log(id))?.lines ?? []).map((l) => l.text);
const stateFile = (): string => join(folder, "deploy", "simulated-state.json");

async function makeLegacy(): Promise<void> {
  const state = (await Bun.file(stateFile()).json()) as { resources: unknown[] };
  state.resources.push(...LEGACY.map((address) => ({ address, type: address.split(".")[0], password: OLD })));
  for (const file of [stateFile(), `${stateFile()}.backup`]) await Bun.write(file, JSON.stringify(state));
}

async function filesWith(text: string): Promise<string[]> {
  const found: string[] = [];
  for await (const file of new Bun.Glob("**/*").scan({ cwd: folder, dot: true })) if ((await Bun.file(join(folder, file)).text()).includes(text)) found.push(file);
  return found;
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "bifrost-cloud-sql-deploy-"));
  uow = new FileUnitOfWork(join(dir, "projects"));
  keys = new MemoryKeyStore();
  store = new SimulatedSqlStore(join(dir, "google", "sql.json"));
  wire();
  ({ id, folder } = await createProject(uow, "Shop"));
  await uow.run(async (tx) => tx.diagrams.update(id, database()));
  await deploy.updateSettings(id, { profile: "default", region: "us-east-1", gcp: { project: GCP.project, region: GCP.region }, reviewPlan: false });
});

afterEach(async () => {
  await deploy.shutdown();
  await rm(dir, { recursive: true, force: true });
});

describe("Cloud SQL passwords in a deploy", () => {
  test("stores the external keys first, and the public run doesn't tell the internal targets", async () => {
    await draw({ ...database(), nodes: [...database().nodes, node("r", "cloudRun", "Api"), node("x", "externalService")], edges: [edge("r", "x"), edge("r", "d")] });
    await keys.write({ projectId: id, nodeId: "x", service: "openai" }, "sk-live");
    const run = await ran();
    expect(run.status).toBe("succeeded");
    expect(run).not.toHaveProperty("sqlPasswords");
    const stored = (await lines()).filter((l) => / stored in | set for user /.test(l));
    expect(stored).toEqual([
      "OpenAI API key stored in sim-openai_secret_name (Google Secret Manager).",
      `${LABEL} stored in ${SECRET} (Google Secret Manager).`,
      `${LABEL} set for user app_user in sim-orders_connection_name.`,
    ]);
    const password = await store.latestEnabled(id, SECRET);
    expect(password).toMatch(/^[A-Za-z0-9]{32}$/);
    expect(await filesWith(password ?? "")).toEqual([]);
  });

  test("cancelling while Google confirms ends the run, and the next deploy keeps the stored password", async () => {
    wire({ failure: "wait" });
    const { id: runId } = await deploy.start(id, "deploy", undefined, GCP);
    while (!(await store.latestEnabled(id, SECRET))) await Bun.sleep(5);
    await deploy.cancel(id, runId);
    const cancelled = await finished();
    expect([cancelled.status, cancelled.error, cancelled.steps.at(-1)?.status]).toEqual(["cancelled", "Cancelled by the user.", "cancelled"]);

    const password = await store.latestEnabled(id, SECRET);
    wire();
    const next = await ran();
    expect([next.status, next.steps.find((s) => s.id === "apply")?.status]).toEqual(["succeeded", "skipped"]);
    expect(await store.latestEnabled(id, SECRET)).toBe(password);
    expect(await lines()).toContain(`${LABEL} kept from ${SECRET} (Google Secret Manager).`);
  });

  test("the failure of the keys in Google Cloud wins over the one of the password", async () => {
    wire({ keysFail: true, failure: "user" });
    const run = await ran();
    expect([run.status, run.error]).toEqual(["failed", `Simulated failure storing the ${LABEL} in Google Cloud.`]);
  });

  test("a migration cleans the old copies even when the password fails, and tells both problems", async () => {
    await ran();
    await makeLegacy();
    wire({ failure: "user" }, ["backup"]);
    const run = await ran();
    expect(run.error).toBe(
      `Could not set the ${LABEL} for user app_user: simulated failure. Could not delete an old copy of the Cloud SQL password: deploy/simulated-state.json.backup.`,
    );
    expect(await filesWith(OLD)).toEqual(["deploy/simulated-state.json.backup"]);
    wire();
    expect((await ran()).status).toBe("succeeded");
    expect(await filesWith(OLD)).toEqual([]);
  });

  test("a run without the keys step cleans in outputs, in a deploy and in a destroy", async () => {
    await ran();
    await makeLegacy();
    await draw({ ...emptyWorkspace(), nodes: [node("q", "pubsub", "Jobs")] });
    wire({}, ["plans"]);
    const failed = await ran();
    expect(failed.steps.map((s) => s.id)).not.toContain("keys");
    expect([failed.status, failed.steps.at(-1)?.id, failed.steps.at(-1)?.status]).toEqual(["failed", "outputs", "failed"]);
    expect(failed.error).toBe(`Could not delete an old copy of the Cloud SQL password: deploy/runs/${failed.id}/plan.tfplan.`);
    wire();
    expect((await ran("destroy")).status).toBe("succeeded");
    expect(await filesWith(OLD)).toEqual([]);
    expect(await store.latestEnabled(id, SECRET)).toBeNull();
  });
});
