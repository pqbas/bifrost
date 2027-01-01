import { describe, expect, test } from "bun:test";
import { BLOCK_KINDS, mergeDiagrams, parseBlockProperties, propertyFields, type Diagram, type PropertyField } from "@bifrost/shared";

function sample(field: PropertyField, name: string): unknown {
  if (field.default !== undefined) return field.default;
  if (field.type === "keyAttribute") return { name: "sk", type: "S" };
  if (field.type === "integer") return field.range?.[0] === 0 ? 30 : (field.range?.[0] ?? 1);
  if (name === "queueName") return "jobs";
  if (name === "bucketName") return "my-bucket-123";
  if (name === "busName") return "orders-bus";
  if (name === "domain") return "api.example.com";
  if (name === "baseUrl") return "https://api.example.com/v1";
  if (["instanceIdentifier", "clusterId"].includes(name)) return "orders-db";
  return "orders";
}

describe("property catalog", () => {
  test("every catalog field is a real property that survives parsing", () => {
    for (const kind of BLOCK_KINDS)
      for (const [name, field] of Object.entries(propertyFields(kind))) {
        const parsed = parseBlockProperties(kind, { kind, [name]: sample(field, name) });
        expect({ kind, name, ok: parsed.ok, kept: parsed.ok && name in parsed.properties }).toEqual({ kind, name, ok: true, kept: true });
      }
  });
});

const d = (nodes: Diagram["nodes"], edges: Diagram["edges"] = []): Diagram => ({ version: 1, name: "D", nodes, edges, zones: [] });
const n = (id: string, x = 0, name?: string) => ({ id, kind: "lambda" as const, position: { x, y: 0 }, ...(name ? { name } : {}) });

describe("three-way diagram merge", () => {
  test("keeps both sides' additions and field-level edits", () => {
    const base = d([n("a")]);
    const local = d([n("a", 50), n("mine")]);
    const remote = d([n("a", 0, "Orders"), n("theirs")], [{ id: "e", source: "a", target: "theirs" }]);
    const merged = mergeDiagrams(base, local, remote);
    expect(merged.nodes).toEqual([n("a", 50, "Orders"), n("theirs"), n("mine")]);
    expect(merged.edges).toHaveLength(1);
  });

  test("a deletion on either side wins over an untouched copy and drops dangling wires", () => {
    const base = d([n("a"), n("b")], [{ id: "e", source: "a", target: "b" }]);
    expect(mergeDiagrams(base, d([n("a")], []), base).nodes.map((x) => x.id)).toEqual(["a"]);
    const merged = mergeDiagrams(base, base, d([n("a")], [{ id: "e", source: "a", target: "b" }]));
    expect(merged.nodes.map((x) => x.id)).toEqual(["a"]);
    expect(merged.edges).toEqual([]);
  });
});
