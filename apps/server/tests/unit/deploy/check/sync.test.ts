import { describe, expect, test } from "bun:test";
import type { SyncIssue, SyncState } from "@bifrost/shared";
import type { CloudRecord, SavedCheck, SavedTracked } from "../../../../src/features/deploy/check/domain/model.js";
import { deploySync, issuesOf, savedAfter } from "../../../../src/features/deploy/check/domain/sync.js";
import { node } from "../../../fixtures.js";

const AT = "2026-12-30T15:00:00.000Z";
const LATER = "2026-12-30T16:00:00.000Z";
const record: CloudRecord = { clouds: { aws: { account: "111111111111", region: "us-east-1" } }, declared: [] };
const diagram = { nodes: [node("q", "sqs"), node("t", "dynamodb")], edges: [] };
const queue: SavedTracked = { address: "aws_sqs_queue.q", type: "aws_sqs_queue", nodeIds: ["q"] };
const table: SavedTracked = { address: "aws_dynamodb_table.t", type: "aws_dynamodb_table", nodeIds: ["t"] };
const issue = (kind: SyncIssue, { address, type, nodeIds }: SavedTracked) => ({ address, type, nodeIds, cloud: "aws" as const, issue: kind });
const saved = (tracked: SavedTracked[], issues: ReturnType<typeof issue>[]): SavedCheck => savedAfter(null, [{ cloud: "aws", error: null, tracked, issues }], AT);
const syncOf = (check: SavedCheck | null, tracked: SavedTracked[] = [queue, table]) => deploySync({ record, saved: check, diagram, deployed: tracked, checking: false });

describe("state of blocks and project", () => {
  const cases: [SyncIssue[], boolean, SyncState][] = [
    [["missing", "outside_state"], true, "missing"],
    [["outside_state", "differs"], true, "outside_state"],
    [["partial"], false, "not_deployed"],
    [["partial"], true, "differs"],
    [["differs"], true, "differs"],
    [[], true, "synced"],
  ];
  for (const [issues, tracked, state] of cases)
    test(`${issues.join(" and ") || "no issue"}, ${tracked ? "tracked" : "not tracked"}: ${state}`, () => {
      const sync = syncOf(saved(tracked ? [queue] : [], issues.map((i) => issue(i, queue))));
      expect(sync.blocks[0]?.state).toBe(state);
      expect(sync.blocks[1]?.state).toBe("not_deployed");
    });

  test("the worst block gives the state of the project", () => {
    expect(syncOf(saved([queue, table], [issue("missing", table)])).state).toBe("missing");
    expect(syncOf(saved([queue, table], [])).state).toBe("synced");
    expect(syncOf(saved([], []), []).state).toBe("not_deployed");
  });

  test("an issue without a drawn block goes to others", () => {
    const sync = syncOf(saved([queue], [issue("partial", { ...table, nodeIds: ["deleted"] })]));
    expect(sync.others).toEqual([{ address: table.address, type: table.type, cloud: "aws", issue: "partial" }]);
    expect(sync.state).toBe("differs");
  });

  test("a project that never deployed has no clouds", () => {
    const sync = deploySync({ record: null, saved: null, diagram, deployed: [], checking: false });
    expect(sync).toMatchObject({ state: "not_deployed", clouds: [], checkedAt: null });
  });
});

describe("failed checks", () => {
  test("a failure removes the states and keeps the time of the last answer", () => {
    const failed = savedAfter(saved([queue], [issue("missing", queue)]), [{ cloud: "aws", error: { code: "no_answer", message: "No answer." } }], LATER);
    const sync = syncOf(failed);
    expect(sync.state).toBeNull();
    expect(sync.checkedAt).toBe(AT);
    expect(sync.clouds[0]).toMatchObject({ checkedAt: AT, attemptedAt: LATER, error: { code: "no_answer" } });
    expect(sync.blocks.every((b) => b.state === null && b.resources.length === 0)).toBe(true);
  });

  test("a cloud that never answered leaves its blocks unknown", () => {
    expect(syncOf(null).blocks.map((b) => b.state)).toEqual([null, null]);
  });
});

test("a declared resource that is neither tracked nor an orphan is partial", () => {
  const declared = [queue, table].map((r) => ({ ...r, sets: [] }));
  const issues = issuesOf("aws", { missing: [], differs: [] }, [queue], declared, []);
  expect(issues.map((i) => [i.address, i.issue])).toEqual([[table.address, "partial"]]);
});
