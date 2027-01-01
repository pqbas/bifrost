import { describe, expect, test } from "bun:test";
import { DIAGRAM_VERSION, type Diagram } from "@bifrost/shared";
import { fromFlow, toFlow, ZONE_Z } from "../src/diagram/mapping";
import type { FlowNode } from "../src/diagram/flow-types";
import { block, wire } from "./helpers";

const diagram: Diagram = {
  version: DIAGRAM_VERSION,
  name: "Pedidos",
  nodes: [
    { id: "q", kind: "sqs", position: { x: 10, y: 20 }, name: "Pedidos", properties: { kind: "sqs", fifo: true } },
    { id: "fn", kind: "lambda", position: { x: 200, y: 20 } },
  ],
  edges: [{ id: "e1", source: "q", target: "fn", sourceHandle: "r", label: "consume" }],
  zones: [{ id: "z", title: "Backend", position: { x: 0, y: 0 }, width: 500, height: 300 }],
};

describe("diagram mapping", () => {
  test("a diagram survives the round trip through React Flow", () => {
    const { nodes, edges } = toFlow(diagram);
    expect(fromFlow("Pedidos", nodes, edges)).toEqual(diagram);
  });

  test("a zone keeps its cloud, also when it is renamed", () => {
    const zones: Diagram["zones"] = [{ id: "g", title: "GCP", position: { x: 0, y: 0 }, width: 480, height: 300, provider: "gcp" }, ...diagram.zones];
    const { nodes, edges } = toFlow({ ...diagram, zones });
    expect(fromFlow("Pedidos", nodes, edges).zones).toEqual(zones);
    const renamed = nodes.map((n) => (n.id === "g" && n.type === "zone" ? { ...n, data: { ...n.data, title: "Prod" } } : n));
    expect(fromFlow("Pedidos", renamed, edges).zones[0]).toMatchObject({ title: "Prod", provider: "gcp" });
  });

  test("zones go first and sit behind the blocks", () => {
    const { nodes } = toFlow(diagram);
    expect(nodes[0]).toMatchObject({ id: "z", type: "zone", zIndex: ZONE_Z, data: { title: "Backend" } });
  });

  test("saving rounds positions, sizes unmeasured zones and drops wires whose ends are gone", () => {
    const nodes: FlowNode[] = [
      { ...block("a", "lambda"), position: { x: 10.6, y: -3.4 } },
      { id: "z", type: "zone", position: { x: 0, y: 0 }, data: { title: "Z" }, measured: { width: 321.4, height: 123.6 } },
      { id: "z2", type: "zone", position: { x: 0, y: 0 }, data: { title: "Z2" } },
    ];
    const saved = fromFlow("D", nodes, [wire("ok", "a", "a"), wire("dangling", "a", "z"), wire("ghost", "x", "a")]);
    expect(saved.nodes[0]?.position).toEqual({ x: 11, y: -3 });
    expect(saved.zones.map((z) => [z.width, z.height])).toEqual([
      [321, 124],
      [400, 260],
    ]);
    expect(saved.edges.map((e) => e.id)).toEqual(["ok"]);
  });

  test("empty names, handles and labels are not persisted", () => {
    const saved = fromFlow("D", [block("a", "lambda", { name: "" })], [{ ...wire("e", "a", "a"), sourceHandle: null, data: { label: "" } }]);
    expect(saved.nodes[0]).toEqual({ id: "a", kind: "lambda", position: { x: 0, y: 0 } });
    expect(saved.edges[0]).toEqual({ id: "e", source: "a", target: "a" });
  });
});
