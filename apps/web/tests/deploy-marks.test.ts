import { describe, expect, test } from "bun:test";
import { runTally, type Diagram } from "@bifrost/shared";
import { decorateEdges, decorateNodes, deployLabels, deployMarksOf } from "../src/deploy/marks";
import { block, plan, resource, run, wire, zone } from "./helpers";

const classes = (items: { id: string; className?: string | undefined }[]): Record<string, string | undefined> =>
  Object.fromEntries(items.map((i) => [i.id, i.className]));

describe("deployMarksOf", () => {
  const planned = run({ status: "review", plan: plan([resource("aws_lambda_function.fn", "create", { nodes: ["fn"] })]) });

  test("paints nothing when hidden, without a plan, with an empty plan or after a discard", () => {
    expect(deployMarksOf(planned, false)).toBeNull();
    expect(deployMarksOf(null, true)).toBeNull();
    expect(deployMarksOf(run({ plan: null }), true)).toBeNull();
    expect(deployMarksOf(run({ plan: plan([]) }), true)).toBeNull();
    expect(deployMarksOf({ ...planned, status: "discarded" }, true)).toBeNull();
  });

  test("flags review runs so unaffected blocks dim", () => {
    expect(deployMarksOf(planned, true)?.review).toBe(true);
    expect(deployMarksOf({ ...planned, status: "running" }, true)?.review).toBe(false);
  });
});

test("an adopted resource counts only as adopted and marks its block", () => {
  const role = (status: "done" | null) => run({ plan: plan([resource("aws_iam_role.fn", "adopt", { nodes: ["fn"] }, status)]) });
  expect(runTally(role("done"))).toEqual({ created: 0, changed: 0, destroyed: 0, adopted: 1, failed: 0 });
  expect(deployMarksOf(role(null), true)?.marks.get("fn")).toEqual({ phase: "plan", action: "adopt" });
});

describe("decorateNodes and decorateEdges", () => {
  const nodes = [block("fn", "lambda", { className: "selected" }), block("db", "dynamodb"), block("idle", "s3"), zone("z")];
  const edges = [wire("e1", "fn", "db"), wire("e2", "idle", "fn")];

  test("plan phase marks each block and wire with its strongest action", () => {
    const marks = deployMarksOf(
      run({
        status: "review",
        plan: plan([
          resource("aws_lambda_function.fn", "update", { nodes: ["fn"] }),
          resource("aws_iam_role.fn", "replace", { nodes: ["fn"], edges: ["e1"] }),
          resource("aws_dynamodb_table.db", "create", { nodes: ["db"] }),
        ]),
      }),
      true,
    );
    expect(classes(decorateNodes(nodes, marks))).toEqual({ fn: "selected dp-mark dp-plan-replace", db: "dp-mark dp-plan-create", idle: "dp-dim", z: undefined });
    expect(classes(decorateEdges(edges, marks))).toEqual({ e1: "dp-mark dp-plan-replace", e2: "dp-dim" });
  });

  test("apply phase shows the most urgent resource status and leaves untouched blocks alone outside review", () => {
    const marks = deployMarksOf(
      run({
        plan: plan([
          resource("aws_lambda_function.fn", "create", { nodes: ["fn"] }, "done"),
          resource("aws_iam_role.fn", "create", { nodes: ["fn"] }, "failed"),
          resource("aws_dynamodb_table.db", "create", { nodes: ["db"], edges: ["e1"] }, null),
        ]),
      }),
      true,
    );
    expect(classes(decorateNodes(nodes, marks))).toEqual({ fn: "selected dp-mark dp-failed", db: "dp-mark dp-pending", idle: "", z: undefined });
    expect(classes(decorateEdges(edges, marks))).toEqual({ e1: "dp-mark dp-pending", e2: "" });
  });

  test("destroy runs add the destroying class", () => {
    const marks = deployMarksOf(run({ kind: "destroy", plan: plan([resource("aws_s3_bucket.idle", "delete", { nodes: ["idle"] }, "running")]) }), true);
    expect(classes(decorateNodes(nodes, marks)).idle).toBe("dp-mark dp-running dp-destroying");
  });

  test("returns the same arrays when there is nothing to paint", () => {
    expect(decorateNodes(nodes, null)).toBe(nodes);
    expect(decorateEdges(edges, null)).toBe(edges);
  });
});

describe("deployLabels", () => {
  test("names blocks by their name, else the block label, and wires by both ends", () => {
    const diagram: Diagram = {
      version: 1,
      name: "D",
      nodes: [
        { id: "fn", kind: "lambda", position: { x: 0, y: 0 }, name: "  Process  " },
        { id: "db", kind: "dynamodb", position: { x: 0, y: 0 }, name: "   " },
      ],
      edges: [
        { id: "e1", source: "fn", target: "db" },
        { id: "e2", source: "fn", target: "gone" },
      ],
      zones: [],
    };
    const labels = deployLabels(diagram);
    expect(labels.get("fn")).toBe("Process");
    expect(labels.get("db")).toBe("DynamoDB");
    expect(labels.get("e1")).toBe("Process → DynamoDB");
    expect(labels.get("e2")).toBe("Process → ?");
    expect(deployLabels(null).size).toBe(0);
  });
});
