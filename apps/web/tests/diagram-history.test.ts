import { describe, expect, test } from "bun:test";
import type { Diagram, DiagramNode } from "@bifrost/shared";
import { DiagramHistory } from "../src/diagram/history";

const queue: DiagramNode = { id: "q", kind: "sqs", position: { x: 0, y: 0 } };
const worker: DiagramNode = { id: "w", kind: "lambda", position: { x: 200, y: 0 }, name: "Worker", properties: { kind: "lambda", timeoutSeconds: 30 } };
const start: Diagram = { version: 1, name: "Demo", nodes: [queue, worker], edges: [{ id: "e", source: "q", target: "w" }], zones: [] };

const moved = (d: Diagram, id: string, x: number): Diagram => ({ ...d, nodes: d.nodes.map((n) => (n.id === id ? { ...n, position: { x, y: 0 } } : n)) });
const without = (d: Diagram, id: string): Diagram => ({
  ...d,
  nodes: d.nodes.filter((n) => n.id !== id),
  edges: d.edges.filter((e) => e.source !== id && e.target !== id),
});

describe("DiagramHistory", () => {
  test("undoing a removal brings back the block, its properties and its wires", () => {
    const history = new DiagramHistory(start);
    history.record(without(start, "w"), 0);
    expect(history.undo()).toEqual(start);
    expect(history.undo()).toBeNull();
  });

  test("moves close in time are one step, and a removal right after is another", () => {
    const history = new DiagramHistory(start);
    history.record(moved(start, "q", 10), 0);
    history.record(moved(start, "q", 20), 400);
    const last = moved(start, "q", 30);
    history.record(last, 800);
    history.record(without(last, "w"), 810);
    expect(history.undo()).toEqual(last);
    expect(history.undo()).toEqual(start);
    expect(history.undo()).toBeNull();
  });

  test("a move never joins the removal before it, nor a move 500 ms earlier", () => {
    const history = new DiagramHistory(start);
    const removed = without(start, "w");
    history.record(removed, 0);
    history.record(moved(removed, "q", 10), 10);
    history.record(moved(removed, "q", 20), 510);
    expect(history.undo()).toEqual(moved(removed, "q", 10));
    expect(history.undo()).toEqual(removed);
    expect(history.undo()).toEqual(start);
  });

  test("undo keeps a block added elsewhere", () => {
    const history = new DiagramHistory(start);
    const local = moved(start, "q", 10);
    const added: DiagramNode = { id: "b", kind: "s3", position: { x: 0, y: 300 } };
    history.record(local, 0);
    history.rebase({ ...local, nodes: [...local.nodes, added] });
    expect(history.undo()).toEqual({ ...start, nodes: [...start.nodes, added] });
  });

  test("undoing a move doesn't bring back a block deleted elsewhere", () => {
    const history = new DiagramHistory(start);
    history.record(moved(start, "w", 10), 0);
    history.rebase(without(start, "w"));
    expect(history.undo()).toBeNull();
  });

  test("the same content adds no step", () => {
    const history = new DiagramHistory(start);
    history.record(structuredClone(start), 0);
    expect(history.undo()).toBeNull();
  });

  test("keeps the last 100 steps", () => {
    const history = new DiagramHistory(start);
    for (let i = 1; i <= 101; i++) history.record(moved(start, "q", i), i * 1000);
    let oldest: Diagram | null = null;
    for (let d = history.undo(); d; d = history.undo()) oldest = d;
    expect(oldest).toEqual(moved(start, "q", 1));
  });
});
