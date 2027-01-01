import { describe, expect, test } from "bun:test";
import { emptyDiagram, NOTHING_MISSING, UNKNOWN_MISSING, type PlannedResource, type RunAdoption, type RunStep, type StepId, type StepStatus } from "@bifrost/shared";
import type { StoredRun } from "../../../src/features/deploy/domain/ports.js";
import { normalizeRun } from "../../../src/features/deploy/domain/pipeline.js";
import { projectStack, runsToKeep, touchedCloud, type StackInput } from "../../../src/features/deploy/domain/stack.js";

const AT = "2026-12-01T10:00:00.000Z";
const step = (id: StepId, status: StepStatus): RunStep => ({ id, status, startedAt: status === "skipped" || status === "pending" ? null : AT, finishedAt: null });
const queue = (status: PlannedResource["status"], overrides: Partial<PlannedResource> = {}): PlannedResource => ({
  address: "aws_sqs_queue.orders",
  type: "aws_sqs_queue",
  action: "create",
  nodeIds: ["q"],
  edgeIds: [],
  status,
  ...overrides,
});
const planOf = (...resources: PlannedResource[]): StoredRun["plan"] => ({ add: 0, change: 0, destroy: 0, resources });
const waiting: RunAdoption = { status: "waiting", message: "", resources: [] };

const run = (id: string, overrides: Partial<StoredRun> = {}): StoredRun => ({
  id,
  kind: "deploy",
  status: "failed",
  steps: [step("plan", "succeeded"), step("apply", "failed"), step("outputs", "skipped")],
  createdAt: AT,
  updatedAt: AT,
  finishedAt: AT,
  profile: "",
  region: "",
  account: "",
  arn: "",
  clouds: ["aws"],
  gcp: null,
  plan: planOf(queue("failed")),
  diagnostics: [],
  outputs: [],
  error: null,
  cancelRequested: false,
  adoption: null,
  index: {} as StoredRun["index"],
  ...overrides,
});

const complete = (id: string, overrides: Partial<StoredRun> = {}): StoredRun =>
  run(id, { status: "succeeded", steps: [step("apply", "succeeded"), step("outputs", "succeeded")], plan: planOf(queue("done")), ...overrides });
const planFailure = (id: string): StoredRun => run(id, { steps: [step("plan", "failed"), step("apply", "skipped")], plan: null });

const nodes = [{ ...emptyDiagram(), id: "q", kind: "sqs" as const, name: "Orders", position: { x: 0, y: 0 } }];
const stackOf = (runs: StoredRun[], overrides: Partial<StackInput> = {}, unreadable: string[] = []) =>
  projectStack({ resources: 5, busy: false, current: null, history: { runs, unreadable }, nodes, ...overrides });
const missingQueue = { ...NOTHING_MISSING, resources: [{ address: "aws_sqs_queue.orders", type: "aws_sqs_queue", action: "create" as const, blocks: [{ nodeId: "q", name: "Orders" }] }] };

describe("state", () => {
  test("busy is in progress with the current run, or without one before it exists", () => {
    const current = run("2", { status: "running" });
    expect(stackOf([complete("1")], { busy: true, current })).toMatchObject({ state: "in_progress", run: { id: "2" }, missing: NOTHING_MISSING });
    expect(stackOf([complete("1")], { busy: true, current: complete("1") })).toMatchObject({ state: "in_progress", run: null });
  });

  test("without resources it is not deployed and keeps the run that touched the cloud", () => {
    expect(stackOf([run("1")], { resources: 0 })).toEqual({ state: "not_deployed", resources: 0, run: { id: "1", kind: "deploy", status: "failed" }, missing: NOTHING_MISSING });
  });

  test("runs that don't touch the cloud never change the state", () => {
    expect(stackOf([planFailure("2"), complete("1")])).toMatchObject({ state: "deployed", run: { id: "1" } });
    expect(stackOf([planFailure("2"), run("1")])).toMatchObject({ state: "partially_deployed", run: { id: "1" }, missing: missingQueue });
  });

  test("an unreadable run counts only when it is newer than the deciding one", () => {
    expect(stackOf([complete("1")], {}, ["2"])).toEqual({ state: "partially_deployed", resources: 5, run: null, missing: UNKNOWN_MISSING });
    expect(stackOf([], {}, ["2"]).missing).toEqual(UNKNOWN_MISSING);
    expect(stackOf([complete("3")], {}, ["2"]).state).toBe("deployed");
  });

  test("the first review keeps the previous state, also while busy", () => {
    const current = run("2", { status: "review", steps: [step("review", "waiting"), step("apply", "pending")] });
    expect(stackOf([complete("1")], { busy: true, current })).toMatchObject({ state: "deployed", run: { id: "1" } });
  });

  test("the review of an adoption is partial with the entries of its new plan", () => {
    const current = run("2", { status: "review", steps: [step("apply", "succeeded")], plan: planOf(queue(null, { action: "adopt" })), adoption: waiting });
    expect(stackOf([complete("1")], { current })).toMatchObject({ state: "partially_deployed", run: { status: "review" }, missing: { known: true, resources: [{ action: "adopt" }] } });
  });

  test("a run saved as running that nobody executes counts as failed", () => {
    expect(stackOf([run("1", { status: "running" })])).toMatchObject({ state: "partially_deployed", run: { status: "failed" } });
  });
});

describe("what is missing", () => {
  test("resources are sorted and lose the blocks that are no longer drawn", () => {
    const stack = stackOf([run("1", { plan: planOf(queue("failed", { address: "b", nodeIds: ["gone"] }), queue("done", { address: "c" }), queue("pending", { address: "a" })) })]);
    expect(stack.missing.resources.map((r) => [r.address, r.blocks.length])).toEqual([["a", 1], ["b", 0]]);
  });

  test("steps are listed when every resource is done", () => {
    const steps = [step("apply", "succeeded"), step("outputs", "succeeded"), step("keys", "failed")];
    expect(stackOf([run("1", { steps, plan: planOf(queue("done")) })]).missing).toEqual({ ...NOTHING_MISSING, steps: ["keys"] });
  });

  test("a plan without changes never misses the apply", () => {
    const steps = [step("apply", "skipped"), step("outputs", "succeeded"), step("keys", "failed")];
    expect(stackOf([run("1", { steps, plan: planOf() })]).missing).toEqual({ ...NOTHING_MISSING, steps: ["keys"] });
  });

  test("it is unknown without a deciding run or after a complete destroy that left resources", () => {
    expect(stackOf([])).toMatchObject({ state: "partially_deployed", run: null, missing: UNKNOWN_MISSING });
    expect(stackOf([complete("1", { kind: "destroy" })])).toMatchObject({ state: "partially_deployed", missing: UNKNOWN_MISSING });
  });
});

describe("runs of older versions", () => {
  const old = (status: string, resources: PlannedResource[]): StoredRun => {
    const { steps: _steps, ...saved } = run("1", { plan: planOf(...resources) });
    return normalizeRun({ ...saved, status } as unknown as StoredRun);
  };

  test("a failed one with a plan touched the cloud and tells what is missing if its resources have a status", () => {
    expect(stackOf([old("failed", [queue("failed")])]).missing).toEqual(missingQueue);
    expect(stackOf([old("applying", [queue("failed")])])).toMatchObject({ run: { status: "failed" }, missing: missingQueue });
  });

  test("without the status of its resources, or with all of them done, it is unknown", () => {
    const { status: _status, ...withoutStatus } = queue(null);
    expect(stackOf([old("failed", [withoutStatus as PlannedResource])]).missing).toEqual(UNKNOWN_MISSING);
    expect(stackOf([old("failed", [queue("done")])]).missing).toEqual(UNKNOWN_MISSING);
  });

  test("an applied one is complete and a planned one never touched the cloud", () => {
    expect(stackOf([old("applied", [queue(null)])]).state).toBe("deployed");
    expect(touchedCloud(old("planned", [queue(null)]))).toBe(false);
  });
});

test("the runs to keep are the deciding one and a newer unreadable one", () => {
  expect(runsToKeep({ runs: [planFailure("3"), run("1")], unreadable: ["2", "0"] }, null)).toEqual(["1", "2"]);
  expect(runsToKeep({ runs: [run("1")], unreadable: ["2"] }, complete("4"))).toEqual(["4"]);
});
