import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AdoptedResource } from "@bifrost/shared";
import { SimulatedCloud } from "../../../../src/features/deploy/adapters/simulated-cloud.js";
import { FileDeployWorkspace } from "../../../../src/features/deploy/adapters/workspace.js";
import { simulatedOwnership } from "../../../../src/features/deploy/adoption/adapters/simulated-ownership.js";
import { OwnershipProof } from "../../../../src/features/deploy/adoption/services/ownership-proof.js";
import { simulatedReaders } from "../../../../src/features/deploy/check/adapters/simulated-reader.js";
import type { StateResource } from "../../../../src/features/deploy/check/domain/model.js";
import { FakeGoogle } from "../../../deploy-fakes.js";
import { storedRun } from "./runs.js";

const PROJECT = { id: "p1", slug: "shop" };
const RUN = storedRun();
const never = new AbortController().signal;

let folder = "";
let cloudFile = "";

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "bifrost-proof-"));
  cloudFile = join(folder, "cloud.json");
});
afterEach(() => rm(folder, { recursive: true, force: true }));

const role = (address: string, name: string): AdoptedResource => ({ address, type: "aws_iam_role", cloud: "aws", name, nodeIds: [], outcome: "pending", reason: null });

async function reasons(resources: AdoptedResource[], { inState = [] as StateResource[], signal = never, file = {} as Record<string, unknown> } = {}) {
  await Bun.write(cloudFile, JSON.stringify(file));
  const cloud = new SimulatedCloud(cloudFile);
  for (const name of new Set(resources.map((r) => r.name ?? ""))) await cloud.add(PROJECT, { address: "", type: "aws_iam_role", name });
  const proof = new OwnershipProof({
    readers: simulatedReaders(cloud, new FakeGoogle(), { aws: "aws", gcloud: "gcloud" }),
    ownership: simulatedOwnership(cloud),
    trackedState: { read: async () => inState },
    workspace: new FileDeployWorkspace(),
    timeoutMs: 20,
  });
  return Object.fromEntries(await proof.rejections({ projectId: PROJECT.id, folder, run: RUN, resources }, signal));
}

const ORDERS = role("aws_iam_role.orders", "orders");

test("the tags of this project are enough", async () => {
  expect(await reasons([ORDERS])).toEqual({});
});

test("a resource that the state has at another address is already tracked", async () => {
  const inState = [{ address: "aws_iam_role.first", type: "aws_iam_role", ids: ["aws_iam_role/orders"] }];
  expect(await reasons([ORDERS, role("aws_iam_role.other", "other")], { inState })).toEqual({ "aws_iam_role.orders": { reason: "already_tracked" } });
});

test("two conflicts over the same resource are both already tracked", async () => {
  expect(await reasons([ORDERS, role("aws_iam_role.twin", "orders"), role("aws_iam_role.other", "other")])).toEqual({
    "aws_iam_role.orders": { reason: "already_tracked" },
    "aws_iam_role.twin": { reason: "already_tracked" },
  });
});

test("tags that can't be read tell why", async () => {
  const of = async (value: string) => (await reasons([ORDERS], { file: { readTags: { [ORDERS.address]: value } } }))[ORDERS.address];
  expect(await of("wait")).toEqual({ reason: "unreadable", detail: "no answer after 30 seconds" });
  expect(await of("failed")).toEqual({ reason: "unreadable", detail: "simulated failure" });
  expect(await of("missing")).toEqual({ reason: "not_found" });
});

test("a cancellation is not an unreadable tag", async () => {
  const abort = new AbortController();
  setTimeout(() => abort.abort(new Error("stopped")), 5);
  await expect(reasons([ORDERS], { signal: abort.signal, file: { readTags: { [ORDERS.address]: "wait" } } })).rejects.toThrow("stopped");
});
