import { expect, test } from "bun:test";
import { emptyDiagram, NOT_DEPLOYED_STACK, type BlockSync, type CloudCheck, type DeployStatusResponse, type Diagram } from "@bifrost/shared";
import { blockSyncMarks, countsToShow } from "../src/deploy/block-sync";

const diagram: Diagram = {
  ...emptyDiagram(),
  nodes: [
    { id: "q", kind: "sqs", position: { x: 0, y: 0 } },
    { id: "t", kind: "dynamodb", position: { x: 0, y: 0 } },
    { id: "g", kind: "pubsub", position: { x: 0, y: 0 } },
  ],
};
const answered: CloudCheck = { cloud: "aws", checkedAt: "2026-12-30T15:00:00.000Z", attemptedAt: "2026-12-30T15:00:00.000Z", error: null };
const failed: CloudCheck = { ...answered, cloud: "gcp", error: { code: "login_required", message: "Sign in." } };
const block = (nodeId: string, state: BlockSync["state"]): BlockSync => ({ nodeId, state, resources: [] });

const statusWith = (blocks: BlockSync[], clouds: CloudCheck[]): DeployStatusResponse => ({
  settings: { profile: "default", region: "us-east-1", reviewPlan: false, gcp: null },
  run: null,
  deployment: null,
  targets: { deploy: [], destroy: [] },
  busy: false,
  simulated: true,
  sync: { state: null, checking: false, checkedAt: null, clouds, blocks, others: [] },
  stack: NOT_DEPLOYED_STACK,
});

test("each block gets the mark of its own clouds", () => {
  const marks = blockSyncMarks(statusWith([block("q", "synced"), block("t", "missing"), block("g", null)], [answered, failed]), diagram);
  expect([...marks]).toEqual([
    ["q", "synced"],
    ["t", "missing"],
    ["g", "unchecked"],
  ]);
});

test("a block that is no longer drawn has no mark, and one not yet reported neither", () => {
  const marks = blockSyncMarks(statusWith([block("gone", "missing"), block("q", null)], [{ ...answered, checkedAt: null }]), diagram);
  expect([...marks]).toEqual([["q", "pending"]]);
});

test("counts follow the order of the states and leave out synced and empty ones", () => {
  const marks = new Map([
    ["a", "unchecked"],
    ["b", "missing"],
    ["c", "synced"],
    ["d", "differs"],
    ["e", "missing"],
  ] as const);
  expect(countsToShow(marks)).toEqual([
    { mark: "differs", count: 1 },
    { mark: "missing", count: 2 },
    { mark: "unchecked", count: 1 },
  ]);
});
