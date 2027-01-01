import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { emptyDiagram, type DeployRun, type DiagramNode } from "@bifrost/shared";
import { SimulatedCloud } from "../../../src/features/deploy/adapters/simulated-cloud.js";
import { SimulatedTerraform } from "../../../src/features/deploy/adapters/simulated-terraform.js";
import { FileDeployWorkspace } from "../../../src/features/deploy/adapters/workspace.js";
import { simulatedOwnership } from "../../../src/features/deploy/adoption/adapters/simulated-ownership.js";
import { simulatedReaders } from "../../../src/features/deploy/check/adapters/simulated-reader.js";
import { SimulatedTrackedState } from "../../../src/features/deploy/check/adapters/simulated-state.js";
import { DeployService } from "../../../src/features/deploy/services/deploy-service.js";
import { createProject } from "../../../src/features/projects/service.js";
import { FileUnitOfWork } from "../../../src/storage/uow.js";
import { FakeAws, FakeGoogle } from "../../deploy-fakes.js";

const ACCOUNT = "111111111111";
const ROLE = "aws_iam_role.orders";
const LAMBDA = "aws_lambda_function.orders";
const BUCKET = "aws_s3_bucket.files";
const ROLE_TEXT = 'IAM role "orders"';

interface CloudEntry {
  address?: string;
  type: string;
  name: string;
  tags?: Record<string, string>;
}
type CloudFile = Record<string, unknown> & { projects?: Record<string, CloudEntry[]> };

let dir = "";
let cloudFile = "";
let uow: FileUnitOfWork;
let deploy: DeployService;
let projectId = "";
let folder = "";

function newService(): DeployService {
  const cloud = new SimulatedCloud(cloudFile);
  const google = new FakeGoogle();
  return new DeployService({
    uow,
    workspace: new FileDeployWorkspace(),
    runner: new SimulatedTerraform(0, undefined, cloud),
    aws: new FakeAws(),
    google,
    cloudReaders: simulatedReaders(cloud, google, { aws: "aws", gcloud: "gcloud" }),
    trackedState: new SimulatedTrackedState(),
    ownership: simulatedOwnership(cloud),
  });
}

const readCloud = async (): Promise<CloudFile> => ((await Bun.file(cloudFile).exists()) ? ((await Bun.file(cloudFile).json()) as CloudFile) : {});

async function simulate(keys: Record<string, unknown>): Promise<void> {
  const { projects } = await readCloud();
  await Bun.write(cloudFile, JSON.stringify({ ...(projects ? { projects } : {}), ...keys }));
}

async function retag(name: string, change: (tags: Record<string, string>) => Record<string, string>): Promise<void> {
  const content = await readCloud();
  for (const entry of content.projects?.[projectId] ?? []) if (entry.name === name) entry.tags = change(entry.tags ?? {});
  await Bun.write(cloudFile, JSON.stringify(content));
}

const withoutId = ({ BifrostProjectId: _id, ...tags }: Record<string, string>): Record<string, string> => tags;

async function current(): Promise<DeployRun> {
  const { run } = await deploy.status(projectId);
  if (!run) throw new Error("no run");
  return run;
}

async function ran(kind: "deploy" | "destroy" = "deploy"): Promise<DeployRun> {
  await deploy.start(projectId, kind, ACCOUNT);
  await deploy.idle(projectId);
  return current();
}

async function until(reached: (run: DeployRun) => boolean): Promise<DeployRun> {
  for (let i = 0; i < 400; i++) {
    const run = await current();
    if (reached(run)) return run;
    await Bun.sleep(5);
  }
  throw new Error("the run never got there");
}

async function leaveOutside(...addresses: string[]): Promise<void> {
  await simulate({ loseCreate: addresses });
  expect((await ran()).status).toBe("failed");
  await simulate({});
}

const noteTexts = async (): Promise<string[]> => ((await deploy.log(projectId))?.lines ?? []).filter((l) => l.text.startsWith("Bifrost:")).map((l) => l.text);
const review = (reviewPlan: boolean) => deploy.updateSettings(projectId, { profile: "default", region: "us-east-1", reviewPlan });
const stepOf = (run: DeployRun, id: string): string | undefined => run.steps.find((s) => s.id === id)?.status;
const inState = async (address: string): Promise<boolean> => (await new SimulatedTrackedState().read(folder)).some((r) => r.address === address);

const node = (id: string, kind: "lambda" | "s3", properties?: DiagramNode["properties"]): DiagramNode => ({ id, kind, name: id, position: { x: 0, y: 0 }, ...(properties ? { properties } : {}) });

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "bifrost-adoption-"));
  cloudFile = join(dir, "cloud.json");
  uow = new FileUnitOfWork(join(dir, "projects"));
  deploy = newService();
  const project = await createProject(uow, "Shop");
  projectId = project.id;
  folder = project.folder;
  await uow.run((tx) => tx.diagrams.update(projectId, { ...emptyDiagram("Shop"), nodes: [node("orders", "lambda"), node("files", "s3", { kind: "s3", bucketName: "shop-files" })] }));
});

afterEach(async () => {
  await deploy.shutdown();
  await rm(dir, { recursive: true, force: true });
});

describe("adoption in a deploy", () => {
  test("adopts what an earlier run left, once, and leaves nothing behind", async () => {
    await leaveOutside(ROLE, LAMBDA);
    const run = await ran();
    expect(run).toMatchObject({ status: "succeeded", error: null });
    expect(run.adoption).toMatchObject({ status: "adopted", message: `Bifrost adopted 2 resources left by an earlier run: ${ROLE_TEXT}, Lambda function "orders".` });
    expect(run.adoption?.resources.map((r) => [r.address, r.outcome, r.reason])).toEqual([[ROLE, "adopted", null], [LAMBDA, "adopted", null]]);
    expect(run.plan?.adopt).toBe(2);
    expect(run.plan?.resources.every((r) => r.status === "done")).toBe(true);
    expect(await noteTexts()).toContain(`Bifrost: adopted 2 resources left by an earlier run: ${ROLE_TEXT}, Lambda function "orders".`);
    expect((await deploy.status(projectId)).deployment?.resources.map((r) => r.address)).toContain(ROLE);

    const runDir = join(folder, "deploy", "runs", run.id);
    expect(await readdir(runDir)).toContain("zz_bifrost_adopt.tf");
    expect((await new FileDeployWorkspace().readRunFiles(folder, run.id)).map((f) => f.name)).not.toContain("zz_bifrost_adopt.tf");

    const again = await ran();
    expect(again).toMatchObject({ status: "succeeded", adoption: null });
    expect(await readdir(join(folder, "deploy", "runs", again.id))).not.toContain("zz_bifrost_adopt.tf");
    expect((await ran("destroy")).status).toBe("succeeded");
    expect((await readCloud()).projects?.[projectId]).toEqual([]);
  });

  test("a run interrupted while creating proves the creation of an older resource", async () => {
    await simulate({ waitCreate: [ROLE] });
    await deploy.start(projectId, "deploy", ACCOUNT);
    await until((r) => r.plan?.resources.find((p) => p.address === ROLE)?.status === "running" && r.plan.resources.filter((p) => p.status === "pending").length === 0);
    await deploy.shutdown();
    deploy = newService();
    const interrupted = await current();
    expect(interrupted.status).toBe("failed");
    expect(interrupted.error).toContain("Interrupted");
    expect(interrupted.plan?.resources.find((p) => p.address === ROLE)?.status).toBe("running");
    await simulate({});
    await retag("orders", withoutId);
    expect((await ran()).adoption?.status).toBe("adopted");
  });

  test("a run that only found the resource is not proof", async () => {
    await simulate({ projects: { [projectId]: [{ type: "aws_iam_role", name: "orders", tags: { ManagedBy: "bifrost", Project: "shop" } }] } });
    for (let i = 0; i < 2; i++) {
      const run = await ran();
      expect(run.status).toBe("failed");
      expect(run.adoption?.resources[0]).toMatchObject({ outcome: "not_adopted", reason: "not_proven" });
      expect(run.error).toBe(
        `${ROLE_TEXT} already exists in AWS, and Bifrost can't prove that it created it. If you don't need it, delete it in AWS. If you do, change its name in the diagram. Then deploy again. Nothing was adopted.`,
      );
      expect(run.adoption?.message).toBe(run.error ?? "");
    }
  });

  test("a bucket with a fixed name blocks the whole adoption", async () => {
    await leaveOutside(ROLE, BUCKET);
    const run = await ran();
    expect(run.adoption?.status).toBe("rejected");
    expect(run.adoption?.resources.map((r) => [r.address, r.name, r.reason])).toEqual([[ROLE, "orders", null], [BUCKET, "shop-files", "unsupported_type"]]);
    expect(run.error).toStartWith(`S3 bucket "shop-files" already exists in AWS, and Bifrost can't adopt that type of resource yet.`);
    expect(await inState(ROLE)).toBe(false);
  });

  test("another failure in the same apply starts no adoption", async () => {
    await leaveOutside(ROLE, LAMBDA);
    await simulate({ projects: { [projectId]: (await readCloud()).projects?.[projectId]?.filter((e) => e.type !== "aws_lambda_function") }, failCreate: [LAMBDA] });
    expect(await ran()).toMatchObject({ status: "failed", adoption: null, error: `simulated failure creating ${LAMBDA}` });
  });

  test("a destroy never adopts", async () => {
    await leaveOutside(ROLE);
    expect(await ran("destroy")).toMatchObject({ status: "succeeded", adoption: null });
  });
});

describe("new plan of an adoption", () => {
  beforeEach(() => leaveOutside(ROLE));

  test("one that deletes or replaces is not applied", async () => {
    await simulate({ adoptPlan: { [BUCKET]: "delete", [ROLE]: "replace" } });
    const run = await ran();
    expect(run.error).toBe(`Adopting ${ROLE_TEXT} would delete or replace ${ROLE}, ${BUCKET}, so Bifrost didn't apply the plan. Review the changes in the diagram and deploy again. Nothing was adopted.`);
    expect(run.adoption?.resources[0]?.reason).toBe("unsafe_plan");
    expect(run.plan?.adopt).toBeUndefined();
  });

  test("one that leaves the resource out is not applied", async () => {
    await simulate({ adoptPlan: { [ROLE]: "omit" } });
    expect((await ran()).error).toBe(`Terraform could not include ${ROLE_TEXT} in the new plan, so Bifrost didn't apply it. Deploy again. Nothing was adopted.`);
  });

  test("one that can't be made fails the adoption", async () => {
    await simulate({ adoptPlan: { [ROLE]: "fail" } });
    const run = await ran();
    expect(run.error).toBe(`simulated failure planning ${ROLE}`);
    expect(run.adoption).toMatchObject({ status: "failed", message: `The deploy failed while adopting ${ROLE_TEXT}. Nothing was adopted. Fix the error and deploy again.` });
  });

  test("another conflict in the retry ends the run", async () => {
    await simulate({ failRetry: { [ROLE]: "conflict" } });
    const run = await ran();
    expect(run.error).toBe(`simulated conflict: ${ROLE} already exists in the cloud Bifrost adopts only once per run. Deploy again.`);
    expect(run.adoption?.status).toBe("failed");
    expect((await noteTexts()).filter((t) => t.includes("Checking whether"))).toHaveLength(1);
  });

  test("a retry cancelled halfway tells what it adopted", async () => {
    await rm(join(folder, "deploy", "simulated-state.json"), { force: true });
    await simulate({ projects: { [projectId]: (await readCloud()).projects?.[projectId]?.filter((e) => e.type === "aws_iam_role" || e.type === "aws_lambda_function") }, failRetry: { [LAMBDA]: "wait" } });
    await deploy.start(projectId, "deploy", ACCOUNT);
    const waiting = await until((r) => r.adoption?.status === "adopting" && r.plan?.resources.find((p) => p.address === LAMBDA)?.status === "running" && r.plan.resources.every((p) => p.status !== "pending"));
    await deploy.cancel(projectId, waiting.id);
    await deploy.idle(projectId);
    const run = await current();
    expect(run).toMatchObject({ status: "cancelled", error: "Cancelled by the user." });
    expect(run.adoption).toMatchObject({ status: "cancelled", message: `The adoption was cancelled. Adopted before it stopped: ${ROLE_TEXT}.` });
    expect(run.adoption?.resources.map((r) => r.outcome)).toEqual(["adopted", "not_adopted"]);
  });

  test("cancelling while the tags are read adopts nothing", async () => {
    await simulate({ readTags: { [ROLE]: "wait" } });
    await deploy.start(projectId, "deploy", ACCOUNT);
    const checking = await until((r) => r.adoption?.status === "checking");
    await deploy.cancel(projectId, checking.id);
    await deploy.idle(projectId);
    expect(await current()).toMatchObject({ status: "cancelled", adoption: { status: "cancelled", message: "The adoption was cancelled. Nothing was adopted." } });
  });
});

describe("adoption with plan review", () => {
  let waiting: DeployRun;

  beforeEach(async () => {
    await leaveOutside(ROLE);
    await review(true);
    const first = await ran();
    await deploy.approve(projectId, first.id);
    await deploy.idle(projectId);
    waiting = await current();
  });

  const approved = async (): Promise<DeployRun> => {
    await deploy.approve(projectId, waiting.id);
    await deploy.idle(projectId);
    return current();
  };

  test("waits, survives a restart and adopts after the approval", async () => {
    expect(waiting).toMatchObject({ status: "review", error: null, adoption: { status: "waiting" } });
    expect([stepOf(waiting, "review"), stepOf(waiting, "apply")]).toEqual(["waiting", "waiting"]);
    expect(waiting.plan?.resources.find((r) => r.address === ROLE)).toMatchObject({ action: "adopt", status: null });
    expect(await inState(ROLE)).toBe(false);
    await deploy.shutdown();
    deploy = newService();
    expect(await approved()).toMatchObject({ status: "succeeded", adoption: { status: "adopted" } });
  });

  test("adopts nothing if the proof changed", async () => {
    await retag("orders", (tags) => ({ ...tags, BifrostProjectId: "another" }));
    const run = await approved();
    expect(run).toMatchObject({ status: "failed", adoption: { status: "rejected" } });
    expect(run.adoption?.resources[0]?.reason).toBe("other_project");
    expect(await inState(ROLE)).toBe(false);
  });

  test("adopts nothing if the plan is discarded", async () => {
    const run = await deploy.discard(projectId, waiting.id);
    expect(run).toMatchObject({ status: "discarded", adoption: { status: "discarded", message: "The plan was discarded. Nothing was adopted." } });
    expect([stepOf(run, "review"), stepOf(run, "apply"), stepOf(run, "outputs")]).toEqual(["cancelled", "cancelled", "skipped"]);
  });
});
