import { describe, expect, test } from "bun:test";
import { emptyDiagram, invalidConnections, type Diagram, type DiagramChange } from "@bifrost/shared";
import { applyChanges } from "../../../src/features/diagram/domain/changes.js";
import { layoutPositions } from "../../../src/features/diagram/domain/layout.js";
import { InvalidInput } from "../../../src/shared/errors.js";

const ids = (diagram: Diagram) => {
  let i = diagram.nodes.length + diagram.edges.length;
  return () => `id${++i}`;
};
const apply = (diagram: Diagram, changes: DiagramChange[]) => applyChanges(diagram, changes, ids(diagram));
const refused = (diagram: Diagram, changes: DiagramChange[]): string => {
  try {
    apply(diagram, changes);
  } catch (err) {
    expect(err).toBeInstanceOf(InvalidInput);
    return (err as Error).message;
  }
  throw new Error("expected the changes to be refused");
};

const api = (): Diagram =>
  apply(emptyDiagram("Orders"), [
    { op: "addBlock", kind: "apiGateway", name: "Public API" },
    { op: "addBlock", kind: "lambda", name: "Orders" },
    { op: "addBlock", kind: "dynamodb", name: "Orders table" },
    { op: "connect", from: "Public API", to: "Orders" },
    { op: "connect", from: "Orders", to: "Orders table", label: "escribe" },
  ]).diagram;

describe("diagram changes", () => {
  test("adds blocks, connects them by name and lays a new diagram out left to right", () => {
    const d = api();
    expect(d.nodes.map((n) => n.name)).toEqual(["Public API", "Orders", "Orders table"]);
    expect(d.edges).toEqual([
      { id: "id4", source: "id1", target: "id2", sourceHandle: "r", targetHandle: "l" },
      { id: "id5", source: "id2", target: "id3", label: "escribe", sourceHandle: "r", targetHandle: "l" },
    ]);
    const xs = d.nodes.map((n) => n.position.x);
    expect(xs[0]).toBeLessThan(xs[1] ?? 0);
    expect(xs[1]).toBeLessThan(xs[2] ?? 0);
    expect(new Set(d.nodes.map((n) => `${n.position.x},${n.position.y}`)).size).toBe(3);
  });

  test("a wire the canvas refuses is refused with the same reason and nothing is applied", () => {
    const message = refused(api(), [
      { op: "addBlock", kind: "sqs", name: "Jobs" },
      { op: "connect", from: "Orders table", to: "Jobs" },
    ]);
    expect(message).toContain("Change 2 (connect) rejected, none were saved");
    expect(message).toContain("DynamoDB doesn't call other services");
    expect(refused(api(), [{ op: "connect", from: "Orders", to: "Public API" }])).toContain("API Gateway only receives requests from clients");
    expect(refused(api(), [{ op: "connect", from: "Public API", to: "Orders" }])).toBe("These blocks are already connected.");
  });

  test("properties are sparse, validated like the inspector and null resets a field", () => {
    const d = apply(api(), [{ op: "updateBlock", block: "Orders", properties: { memoryMb: 1024, runtime: "python3.13" } }]).diagram;
    expect(d.nodes[1]?.properties).toEqual({ kind: "lambda", memoryMb: 1024, runtime: "python3.13" });
    const reset = apply(d, [{ op: "updateBlock", block: "Orders", properties: { memoryMb: null, runtime: null } }]).diagram;
    expect(reset.nodes[1]?.properties).toBeUndefined();
    expect(refused(d, [{ op: "updateBlock", block: "Orders", properties: { memoryMb: 50 } }])).toContain("memoryMb: Must be between 128 and 10240.");
    expect(refused(d, [{ op: "updateBlock", block: "Orders", properties: { runtime: "go1.x" } }])).toContain("runtime: Must be one of");
    expect(refused(d, [{ op: "updateBlock", block: "Orders", properties: { color: "red" } }])).toContain("It accepts: functionName, runtime");
  });

  test("a property change that would break an existing wire is refused", () => {
    const d = apply(emptyDiagram(), [
      { op: "addBlock", kind: "sns", name: "Topic" },
      { op: "addBlock", kind: "sqs", name: "Queue" },
      { op: "connect", from: "Topic", to: "Queue" },
    ]).diagram;
    expect(refused(d, [{ op: "updateBlock", block: "Queue", properties: { fifo: true, queueName: "q.fifo" } }])).toContain("breaks the connection SNS \"Topic\" -> SQS \"Queue\": A standard SNS topic can't deliver to a FIFO queue.");
    expect(invalidConnections(d)).toEqual([]);
  });

  test("names stay unique so the AI can refer to blocks by name", () => {
    const d = apply(api(), [{ op: "addBlock", kind: "lambda" }, { op: "addBlock", kind: "lambda" }]).diagram;
    expect(d.nodes.slice(3).map((n) => n.name)).toEqual(["Lambda", "Lambda 2"]);
    expect(refused(api(), [{ op: "addBlock", kind: "lambda", name: "orders" }])).toContain('A block named "Orders"');
    expect(refused(api(), [{ op: "removeBlock", block: "Nope" }])).toContain('There is no block "Nope"');
  });

  test("new blocks connected to existing ones go next to them without moving the user's blocks", () => {
    const before = api();
    const d = apply(before, [
      { op: "addBlock", kind: "sqs", name: "Jobs" },
      { op: "connect", from: "Orders", to: "Jobs" },
    ]).diagram;
    expect(d.nodes.slice(0, 3)).toEqual(before.nodes);
    const orders = d.nodes[1]?.position;
    const jobs = d.nodes[3]?.position;
    expect(jobs?.x).toBe((orders?.x ?? 0) + 240);
    expect(d.nodes.filter((n) => n.position.x === jobs?.x && n.position.y === jobs?.y)).toHaveLength(1);
  });

  test("remove, disconnect, move and layout", () => {
    let d = apply(api(), [{ op: "disconnect", from: "Orders", to: "Orders table" }]).diagram;
    expect(d.edges).toHaveLength(1);
    d = apply(d, [{ op: "updateBlock", block: "Orders table", position: { x: 5, y: 7 } }]).diagram;
    expect(d.nodes[2]?.position).toEqual({ x: 5, y: 7 });
    d = apply(d, [{ op: "removeBlock", block: "Orders" }]).diagram;
    expect(d.nodes).toHaveLength(2);
    expect(d.edges).toHaveLength(0);
    const laid = apply(api(), [{ op: "layout" }]).diagram;
    expect(laid.nodes.map((n) => n.position)).toEqual([...layoutPositions(api()).values()]);
  });
});

describe("external services and zones", () => {
  const zoned = (): Diagram => {
    const base = api();
    const xs = base.nodes.map((n) => n.position.x);
    const ys = base.nodes.map((n) => n.position.y);
    const zone = { id: "aws", title: "AWS", position: { x: Math.min(...xs) - 40, y: Math.min(...ys) - 40 }, width: 2000, height: 800 };
    return { ...base, zones: [zone] };
  };
  const right = (d: Diagram): number => Math.max(...d.zones.map((z) => z.position.x + z.width));

  test("an added or laid out external service lands outside the zones, AWS blocks stay inside", () => {
    const added = apply(zoned(), [{ op: "addBlock", kind: "externalService", name: "OpenAI" }, { op: "connect", from: "Orders", to: "OpenAI" }]).diagram;
    const openai = added.nodes.find((n) => n.name === "OpenAI");
    expect(openai?.position.x).toBeGreaterThan(right(added));
    const near = apply(zoned(), [{ op: "addBlock", kind: "externalService", name: "Stripe", near: "Orders" }]).diagram;
    expect(near.nodes.find((n) => n.name === "Stripe")?.position.x).toBeGreaterThan(right(near));
    const laid = apply(added, [{ op: "layout" }]).diagram;
    expect(laid.nodes.find((n) => n.name === "OpenAI")?.position.x).toBeGreaterThan(right(laid));
    expect(laid.nodes.filter((n) => n.kind !== "externalService").every((n) => n.position.x < right(laid))).toBe(true);
  });
});
