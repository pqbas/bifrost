import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DeployKind, DeployRun, DeployStatusResponse, Diagram, DiagramNode, StepId } from "@bifrost/shared";
import { FileDeployWorkspace } from "../../../src/features/deploy/adapters/workspace.js";
import { DeployService, type DeployEvent } from "../../../src/features/deploy/services/deploy-service.js";
import { createProject } from "../../../src/features/projects/service.js";
import { Conflict, InvalidInput } from "../../../src/shared/errors.js";
import { FileUnitOfWork } from "../../../src/storage/uow.js";
import { FakeAws, ScriptedTerraform, fakeGenerate } from "../../deploy-fakes.js";
import { edge, orderPipeline } from "../../fixtures.js";

const ACCOUNT = "111111111111";

let dir = "";
let uow: FileUnitOfWork;
let terraform: ScriptedTerraform;
let aws: FakeAws;
let deploy: DeployService;
let projectId = "";
let folder = "";

async function ran(kind: DeployKind = "deploy", account = ACCOUNT): Promise<DeployStatusResponse> {
  await deploy.start(projectId, kind, account);
  await deploy.idle(projectId);
  return deploy.status(projectId);
}

const stepStatuses = (run: DeployRun | null | undefined): Record<string, string> => Object.fromEntries((run?.steps ?? []).map((s) => [s.id, s.status]));
const saveDiagram = (u: FileUnitOfWork, id: string, diagram: Diagram): Promise<void> => u.run((tx) => tx.diagrams.update(id, diagram));
const service = (runner: ScriptedTerraform = terraform): DeployService =>
  new DeployService({ uow, workspace: new FileDeployWorkspace(), runner, aws, generate: fakeGenerate });
const withNode = (diagram: Diagram, node: DiagramNode): Diagram => ({ ...diagram, nodes: [...diagram.nodes, node] });
const reviewOn = (): Promise<DeployStatusResponse> => deploy.updateSettings(projectId, { profile: "default", region: "us-east-1", reviewPlan: true });

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "bifrost-deploy-"));
  uow = new FileUnitOfWork(join(dir, "projects"));
  terraform = new ScriptedTerraform();
  aws = new FakeAws();
  deploy = service();
  const project = await createProject(uow, "Orders");
  projectId = project.id;
  folder = project.folder;
  await saveDiagram(uow, projectId, orderPipeline());
});

afterEach(async () => {
  await deploy.shutdown();
  await rm(dir, { recursive: true, force: true });
});

describe("deploy pipeline", () => {
  test("one click runs every step in order and creates the infrastructure", async () => {
    const events: DeployEvent[] = [];
    deploy.subscribe(projectId, (e) => events.push(e));
    const status = await ran();
    const run = status.run;
    expect(run?.status).toBe("succeeded");
    expect(terraform.ops()).toEqual(["init", "validate", "plan", "show-plan", "apply", "show-state"]);
    expect(run?.steps.map((s) => s.id)).toEqual(["prepare", "init", "validate", "plan", "apply", "outputs"]);
    expect(run?.steps.every((s) => s.status === "succeeded" && s.startedAt !== null && s.finishedAt !== null && s.startedAt <= s.finishedAt)).toBe(true);
    expect(run?.finishedAt).not.toBeNull();
    expect(terraform.calls[0]?.cwd).toBe(join(folder, "deploy", "runs", run?.id ?? ""));
    expect(terraform.calls.every((c) => c.cwd === terraform.calls[0]?.cwd)).toBe(true);
    expect(terraform.calls[0]?.aws).toEqual({ profile: "default", region: "us-east-1" });
    expect(run?.account).toBe(ACCOUNT);
    expect(run?.plan?.resources.every((r) => r.status === "done")).toBe(true);
    expect(status.deployment?.resources.length).toBe(run?.plan?.resources.length ?? -1);
    expect(run?.outputs.length).toBeGreaterThan(0);
    expect(run?.outputs).toEqual(status.deployment?.outputs ?? []);
    expect(status.busy).toBe(false);

    const order = events
      .filter((e): e is Extract<DeployEvent, { name: "status" }> => e.name === "status")
      .flatMap((e) => e.data.run?.steps.filter((s) => s.status === "running").map((s) => s.id) ?? []);
    expect([...new Set(order)]).toEqual(["prepare", "init", "validate", "plan", "apply", "outputs"]);
  });

  test("each step keeps its own log, with terraform's JSON as readable lines and the raw line kept", async () => {
    const events: DeployEvent[] = [];
    deploy.subscribe(projectId, (e) => events.push(e));
    await ran();
    const lines = (await deploy.log(projectId))?.lines ?? [];
    const of = (step: StepId) => lines.filter((l) => l.step === step);
    expect(of("prepare").some((l) => l.text.includes("••••1111"))).toBe(true);
    expect(lines.some((l) => l.text.includes(ACCOUNT))).toBe(false);
    expect(of("init").some((l) => l.text.includes("successfully initialized"))).toBe(true);
    expect(of("validate").some((l) => l.text.includes("configuration is valid") && l.level === "ok")).toBe(true);
    expect(of("plan").some((l) => l.text.includes("plan listo"))).toBe(true);
    const creating = of("apply").find((l) => l.text.endsWith("Creating..."));
    expect(creating?.raw).toContain('"type":"apply_start"');
    expect(of("apply").some((l) => l.text.includes("complete") && l.level === "ok")).toBe(true);
    expect(of("outputs").some((l) => l.text.includes(" = "))).toBe(true);
    const streamed = events.filter((e): e is Extract<DeployEvent, { name: "log" }> => e.name === "log").flatMap((e) => e.data.lines);
    expect(new Set(streamed.map((l) => l.step))).toEqual(new Set(["prepare", "init", "validate", "plan", "apply", "outputs"]));
  });

  for (const op of ["init", "validate", "plan", "apply"] as const) {
    test(`a failure in terraform ${op} halts the pipeline at that step`, async () => {
      terraform.fail(op, `${op} exploded`);
      const status = await ran();
      const run = status.run;
      const failedStep = op;
      expect(run?.status).toBe("failed");
      expect(run?.error).toBe(`${op} exploded`);
      const ids = run?.steps.map((s) => s.id) ?? [];
      const at = ids.indexOf(failedStep);
      run?.steps.forEach((s, i) => expect(s.status).toBe(i < at ? "succeeded" : i === at ? "failed" : "skipped"));
      const ops = terraform.ops();
      expect(ops.at(-1)).toBe(op === "apply" ? "show-state" : op);
      expect((await deploy.log(projectId))?.lines.some((l) => l.step === failedStep && l.level === "error")).toBe(true);
      expect(status.busy).toBe(false);
    });
  }

  test("a failure while preparing stops before terraform runs", async () => {
    aws.failure = 'No se pudo validar el perfil "default"';
    const status = await ran();
    expect(stepStatuses(status.run)).toMatchObject({ prepare: "failed", init: "skipped", apply: "skipped" });
    expect(status.run?.error).toContain("No se pudo validar");
    expect(terraform.calls).toEqual([]);
    expect(status.busy).toBe(false);
  });

  test("a profile that points to another account than the confirmed one fails the prepare step", async () => {
    const status = await ran("deploy", "999999999999");
    expect(status.run?.status).toBe("failed");
    expect(status.run?.error).toContain("••••9999");
    expect(terraform.calls).toEqual([]);
  });

  test("a failure reading outputs fails the last step but keeps the deployment", async () => {
    terraform.fail("show-state", "state unreadable");
    const status = await ran();
    expect(stepStatuses(status.run)).toMatchObject({ apply: "succeeded", outputs: "failed" });
    expect(status.run?.error).toBe("state unreadable");
  });

  test("a failing resource fails apply, keeps the others in the deployment and skips outputs", async () => {
    await saveDiagram(uow, projectId, withNode(orderPipeline(), { id: "broken", kind: "sqs", name: "Falla", position: { x: 0, y: 0 } }));
    const status = await ran();
    expect(status.run?.status).toBe("failed");
    expect(status.run?.error).toContain("simulated failure");
    expect(stepStatuses(status.run)).toMatchObject({ apply: "failed", outputs: "skipped" });
    const broken = status.run?.plan?.resources.filter((r) => r.nodeIds.includes("broken")) ?? [];
    expect(broken.some((r) => r.status === "failed")).toBe(true);
    const done = status.run?.plan?.resources.filter((r) => r.status === "done") ?? [];
    expect(done.length).toBeGreaterThan(0);
    expect(status.deployment?.resources.length).toBe(done.length);
  });

  test("cancel during apply stops terraform, keeps the partial state and frees the project", async () => {
    const gate = terraform.hold("apply");
    const run = await deploy.start(projectId, "deploy", ACCOUNT);
    await gate.reached;
    const cancelling = await deploy.cancel(projectId, run.id);
    expect(cancelling.cancelRequested).toBe(true);
    await deploy.idle(projectId);
    const status = await deploy.status(projectId);
    expect(status.run?.status).toBe("cancelled");
    expect(stepStatuses(status.run)).toMatchObject({ plan: "succeeded", apply: "cancelled", outputs: "skipped" });
    expect(terraform.ops().at(-1)).toBe("show-state");
    expect(status.busy).toBe(false);
    expect((await deploy.log(projectId))?.lines.some((l) => l.step === "apply" && l.text.includes("cancelación pedida"))).toBe(true);
  });

  test("cancel during init marks init cancelled and never plans", async () => {
    const gate = terraform.hold("init");
    const run = await deploy.start(projectId, "deploy", ACCOUNT);
    await gate.reached;
    await deploy.cancel(projectId, run.id);
    await deploy.idle(projectId);
    const status = await deploy.status(projectId);
    expect(stepStatuses(status.run)).toEqual({ prepare: "succeeded", init: "cancelled", validate: "skipped", plan: "skipped", apply: "skipped", outputs: "skipped" });
    expect(terraform.ops()).toEqual(["init"]);
  });

  test("with review on, the pipeline pauses after plan until the plan is approved", async () => {
    await reviewOn();
    const paused = await ran();
    expect(paused.run?.status).toBe("review");
    expect(stepStatuses(paused.run)).toMatchObject({ plan: "succeeded", review: "waiting", apply: "pending", outputs: "pending" });
    expect(paused.busy).toBe(false);
    expect(terraform.ops()).not.toContain("apply");
    expect(paused.deployment).toBeNull();

    await deploy.approve(projectId, paused.run?.id ?? "");
    await deploy.idle(projectId);
    const done = await deploy.status(projectId);
    expect(done.run?.status).toBe("succeeded");
    expect(done.run?.id).toBe(paused.run?.id ?? "");
    expect(stepStatuses(done.run)).toMatchObject({ review: "succeeded", apply: "succeeded", outputs: "succeeded" });
    expect(done.deployment?.resources.length).toBeGreaterThan(0);
    await expect(deploy.approve(projectId, paused.run?.id ?? "")).rejects.toBeInstanceOf(Conflict);
  });

  test("a paused plan can be discarded, and approving refuses another account", async () => {
    await reviewOn();
    const first = await ran();
    const discarded = await deploy.cancel(projectId, first.run?.id ?? "");
    expect(discarded.status).toBe("discarded");
    expect(stepStatuses(discarded)).toMatchObject({ review: "cancelled", apply: "skipped" });
    await expect(deploy.approve(projectId, first.run?.id ?? "")).rejects.toBeInstanceOf(Conflict);

    const second = await ran();
    aws.account = "333333333333";
    await expect(deploy.approve(projectId, second.run?.id ?? "")).rejects.toBeInstanceOf(Conflict);
    expect((await deploy.status(projectId)).busy).toBe(false);
  });

  test("a deploy with no changes skips apply and still reads the outputs", async () => {
    await ran();
    const again = await ran();
    expect(again.run?.status).toBe("succeeded");
    expect(again.run?.plan?.resources).toEqual([]);
    expect(stepStatuses(again.run)).toMatchObject({ plan: "succeeded", apply: "skipped", outputs: "succeeded" });
  });

  test("destroy runs init, plan -destroy and destroy, and clears the deployment", async () => {
    await expect(deploy.start(projectId, "destroy", ACCOUNT)).rejects.toBeInstanceOf(InvalidInput);
    const deployed = await ran();
    const count = deployed.deployment?.resources.length ?? 0;
    terraform.calls.length = 0;
    const destroyed = await ran("destroy");
    expect(destroyed.run?.kind).toBe("destroy");
    expect(destroyed.run?.steps.map((s) => s.id)).toEqual(["prepare", "init", "plan", "apply", "outputs"]);
    expect(terraform.ops()).toEqual(["init", "plan", "show-plan", "apply", "show-state"]);
    expect(destroyed.run?.plan?.destroy).toBe(count);
    expect(destroyed.run?.plan?.resources.every((r) => r.action === "delete" && r.status === "done")).toBe(true);
    expect(destroyed.run?.status).toBe("succeeded");
    expect(destroyed.deployment?.resources).toEqual([]);
    expect(destroyed.deployment?.outputs).toEqual([]);
  });

  test("a deploy is refused while the diagram has wires with no AWS equivalent, and destroy still works", async () => {
    const deployed = await ran();
    const runs = (await deploy.runHistory(projectId)).length;
    const broken = orderPipeline();
    await saveDiagram(uow, projectId, { ...broken, edges: [...broken.edges, edge("table", "worker"), edge("worker", "api")] });
    terraform.calls.length = 0;

    const refusal = deploy.start(projectId, "deploy", ACCOUNT);
    await expect(refusal).rejects.toBeInstanceOf(InvalidInput);
    await expect(refusal).rejects.toThrow(/No se puede desplegar: el diagrama tiene 2 conexiones que no existen en AWS/);
    await expect(refusal).rejects.toThrow('DynamoDB "Orders table" -> Lambda "Process order"');
    expect(terraform.calls).toEqual([]);
    expect(deploy.isBusy(projectId)).toBe(false);
    expect((await deploy.runHistory(projectId)).length).toBe(runs);

    const destroyed = await ran("destroy");
    expect(destroyed.run?.status).toBe("succeeded");
    expect(destroyed.run?.plan?.destroy).toBe(deployed.deployment?.resources.length ?? -1);
    expect(destroyed.deployment?.resources).toEqual([]);
  });

  test("the settings choose the profile and region, and the region is locked while resources exist", async () => {
    await deploy.updateSettings(projectId, { profile: "sandbox", region: "eu-west-1", reviewPlan: false });
    const deployed = await ran();
    expect(terraform.calls[0]?.aws).toEqual({ profile: "sandbox", region: "eu-west-1" });
    expect(deployed.deployment?.region).toBe("eu-west-1");
    await expect(deploy.updateSettings(projectId, { profile: "sandbox", region: "us-east-1", reviewPlan: false })).rejects.toBeInstanceOf(Conflict);
    await deploy.updateSettings(projectId, { profile: "default", region: "eu-west-1", reviewPlan: true });
    expect((await deploy.status(projectId)).settings.reviewPlan).toBe(true);
  });

  test("a project whose resources are in another account refuses a new run", async () => {
    await ran();
    aws.account = "222222222222";
    const status = await ran("deploy", "222222222222");
    expect(status.run?.status).toBe("failed");
    expect(status.run?.error).toContain("••••1111");
  });

  test("only one terraform operation runs per project at a time", async () => {
    const gate = terraform.hold("plan");
    await deploy.start(projectId, "deploy", ACCOUNT);
    await gate.reached;
    expect((await deploy.status(projectId)).busy).toBe(true);
    await expect(deploy.start(projectId, "deploy", ACCOUNT)).rejects.toBeInstanceOf(Conflict);
    await expect(deploy.updateSettings(projectId, { profile: "default", region: "us-east-2", reviewPlan: false })).rejects.toBeInstanceOf(Conflict);
    gate.release();
    await deploy.idle(projectId);
    expect((await deploy.status(projectId)).run?.status).toBe("succeeded");
    expect(terraform.ops().filter((o) => o === "plan")).toHaveLength(1);
  });

  test("edits saved during a run never touch its snapshot", async () => {
    const gate = terraform.hold("plan");
    await deploy.start(projectId, "deploy", ACCOUNT);
    await gate.reached;
    await saveDiagram(uow, projectId, withNode(orderPipeline(), { id: "extra", kind: "sqs", name: "Late queue", position: { x: 0, y: 0 } }));
    gate.release();
    await deploy.idle(projectId);
    const planFiles = terraform.calls.find((c) => c.op === "plan")?.files;
    expect(terraform.calls.find((c) => c.op === "apply")?.files).toEqual(planFiles ?? {});
    const status = await deploy.status(projectId);
    expect(status.deployment?.resources.some((r) => r.nodeIds.includes("extra"))).toBe(false);
  });

  test("a run interrupted by a server stop is reported as failed after a restart", async () => {
    const gate = terraform.hold("apply");
    await deploy.start(projectId, "deploy", ACCOUNT);
    await gate.reached;
    const status = await service(new ScriptedTerraform()).status(projectId);
    expect(status.run?.status).toBe("failed");
    expect(status.run?.error).toContain("Interrumpido");
    expect(stepStatuses(status.run)).toMatchObject({ plan: "succeeded", apply: "failed", outputs: "skipped" });
    gate.release();
    await deploy.idle(projectId);
  });

  test("past runs and their per-step logs stay readable from disk", async () => {
    terraform.fail("validate", "bad config");
    const failed = (await ran()).run;
    terraform.failing.clear();
    const good = (await ran()).run;
    const fresh = service();
    const history = await fresh.runHistory(projectId);
    expect(history.map((r) => r.id)).toEqual([good?.id ?? "", failed?.id ?? ""]);
    expect(history[1]?.status).toBe("failed");
    const old = await fresh.runLog(projectId, failed?.id ?? "");
    expect(old.lines.some((l) => l.step === "validate" && l.text.includes("bad config"))).toBe(true);
    expect(old.lines.some((l) => l.step === "apply")).toBe(false);
    await expect(fresh.runLog(projectId, "20990101T000000Z-zzz")).rejects.toThrow();
  });
});
