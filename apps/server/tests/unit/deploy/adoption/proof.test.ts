import { describe, expect, test } from "bun:test";
import type { PlannedResource } from "@bifrost/shared";
import { isCandidate, judge, provesCreation, type Verdict } from "../../../../src/features/deploy/adoption/domain/proof.js";
import type { StoredRun } from "../../../../src/features/deploy/domain/ports.js";
import { storedRun } from "./runs.js";

const ADDRESS = "aws_iam_role.orders";
const ROLE = { type: "aws_iam_role", name: "shop-orders" } as const;
const EXPECTED = [{ address: ADDRESS, type: ROLE.type, name: ROLE.name, prefix: false }];
const PLACE = { profile: "default", region: "us-east-1", account: "111111111111" };

describe("tags", () => {
  const own = { ManagedBy: "bifrost", Project: "shop", BifrostProjectId: "p1" };
  const cases: Array<[string, Record<string, unknown>, Verdict]> = [
    ["own id", own, "adoptable"],
    ["own id with another slug", { ...own, Project: "other" }, "adoptable"],
    ["another id", { ...own, BifrostProjectId: "p2" }, "other_project"],
    ["empty id", { ...own, BifrostProjectId: "" }, "other_project"],
    ["own slug without id", { ManagedBy: "bifrost", Project: "shop" }, "needs_earlier_run"],
    ["another slug without id", { ManagedBy: "bifrost", Project: "Shop" }, "other_project"],
    ["no slug and no id", { ManagedBy: "bifrost" }, "not_proven"],
    ["another tool", { ...own, ManagedBy: "pulumi" }, "other_tool"],
    ["empty manager", { ...own, ManagedBy: "" }, "other_tool"],
    ["no manager", { Project: "shop", BifrostProjectId: "p1" }, "not_proven"],
    ["no tags", {}, "not_proven"],
  ];
  test.each(cases)("%s", (_, tags, verdict) => expect(judge({ cloud: "aws", tags, projectId: "p1", slug: "shop" })).toBe(verdict));

  test("labels of Google Cloud", () => {
    expect(judge({ cloud: "gcp", tags: { "managed-by": "bifrost", "bifrost-project-id": "p1" }, projectId: "p1", slug: "shop" })).toBe("adoptable");
  });
});

describe("runs that can prove something", () => {
  const candidate = (overrides: Partial<StoredRun>): boolean => isCandidate("aws", storedRun({ id: "old", status: "failed", ...overrides }), "now", PLACE);

  test("an earlier deploy in the same place that didn't finish", () => {
    expect(candidate({})).toBe(true);
    expect(candidate({ status: "cancelled", profile: "another" })).toBe(true);
  });

  test("no other run", () => {
    const others: Partial<StoredRun>[] = [{ id: "now" }, { kind: "destroy" }, { status: "succeeded" }, { status: "discarded" }, { region: "eu-west-1" }, { account: "222222222222" }, { account: "" }, { clouds: ["gcp"] }];
    for (const other of others) expect(candidate(other)).toBe(false);
  });
});

describe("proof of a creation", () => {
  const planned = (entry: Partial<PlannedResource>): StoredRun["plan"] => ({
    add: 1,
    change: 0,
    destroy: 0,
    resources: [{ address: ADDRESS, type: ROLE.type, action: "create", nodeIds: [], edgeIds: [], status: "failed", ...entry }],
  });
  const proves = (overrides: Partial<StoredRun>): boolean => provesCreation(storedRun({ status: "failed", plan: planned({}), ...overrides }), EXPECTED, ROLE);
  const conflict = (address: string | null) => ({ severity: "error" as const, summary: "it already exists", detail: "", address });

  test("it tried and didn't finish", () => {
    expect(proves({})).toBe(true);
    expect(proves({ plan: planned({ action: "replace", status: "running" }) })).toBe(true);
    expect(proves({ diagnostics: [conflict("aws_iam_role.other")] })).toBe(true);
  });

  test("it never tried, finished or did something else", () => {
    for (const entry of [{ status: "pending" }, { status: "done" }, { status: null }, { action: "update" }, { action: "adopt" }] as const) expect(proves({ plan: planned(entry) })).toBe(false);
    expect(proves({ plan: null })).toBe(false);
  });

  test("it failed because the resource already existed", () => {
    expect(proves({ diagnostics: [conflict(ADDRESS)] })).toBe(false);
    expect(proves({ diagnostics: [conflict(null)] })).toBe(false);
    expect(proves({ error: "Error: it already exists" })).toBe(false);
  });

  test("it generated another name", () => {
    expect(provesCreation(storedRun({ status: "failed", plan: planned({}) }), [{ ...EXPECTED[0]!, name: "shop-old" }], ROLE)).toBe(false);
  });
});
