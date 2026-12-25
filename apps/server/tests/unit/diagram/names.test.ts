import { describe, expect, test } from "bun:test";
import { BLOCK_NAME_MAX, blockNameError, emptyDiagram, parseDiagram, type Diagram, type DiagramChange } from "@bifrost/shared";
import { applyChanges } from "../../../src/features/diagram/domain/changes.js";
import { toDiagram } from "../../../src/shared/diagram.js";
import { parseCreateBody, parseNameBody } from "../../../src/features/projects/schemas.js";
import { InvalidInput } from "../../../src/shared/errors.js";

const storedWithBadTexts = (): unknown => ({
  version: 1,
  name: "Shop\nevil",
  nodes: [
    { id: "a", kind: "lambda", position: { x: 0, y: 0 }, name: "x */\nimport('child_process')" },
    { id: "b", kind: "sqs", position: { x: 0, y: 0 }, name: "\n\t" },
    { id: "c", kind: "sns", position: { x: 0, y: 0 }, name: "n".repeat(BLOCK_NAME_MAX + 20) },
    { id: "d", kind: "s3", position: { x: 0, y: 0 }, name: "Fotos" },
  ],
  edges: [{ id: "e", source: "a", target: "b", label: "lee\u2028todo" }],
  zones: [{ id: "z", title: "Cuenta\u202E", position: { x: 0, y: 0 }, width: 10, height: 10 }],
});

const refusal = (run: () => unknown): string => {
  try {
    run();
  } catch (err) {
    expect(err).toBeInstanceOf(InvalidInput);
    return (err as Error).message;
  }
  throw new Error("expected a refusal");
};

describe("block name validation", () => {
  test("refuses control characters, newlines, bidi overrides and long names with a Spanish reason", () => {
    expect(blockNameError("Pedidos")).toBeNull();
    expect(blockNameError("")).toBeNull();
    expect(blockNameError("a\nb")).toContain("saltos de línea");
    expect(blockNameError("a\tb")).toContain("caracteres de control");
    expect(blockNameError("a\u2028b")).not.toBeNull();
    expect(blockNameError("a\u202Eb")).not.toBeNull();
    expect(blockNameError("x".repeat(BLOCK_NAME_MAX + 1))).toBe(`El nombre admite hasta ${BLOCK_NAME_MAX} caracteres.`);
  });

  test("a stored diagram with bad texts still loads, cleaned, without losing blocks", () => {
    const parsed = parseDiagram(storedWithBadTexts());
    if (!parsed.ok) throw new Error(parsed.error);
    const d = parsed.diagram;
    expect(d.name).toBe("Shop evil");
    expect(d.nodes.map((n) => n.name)).toEqual(["x */ import('child_process')", undefined, "n".repeat(BLOCK_NAME_MAX), "Fotos"]);
    expect(d.edges[0]?.label).toBe("lee todo");
    expect(d.zones[0]?.title).toBe("Cuenta");
  });

  test("a diagram sent to be saved with a bad name is refused", () => {
    expect(refusal(() => toDiagram(storedWithBadTexts()))).toContain("saltos de línea");
    const ok = toDiagram({ version: 1, name: "Shop", nodes: [{ id: "a", kind: "lambda", position: { x: 0, y: 0 }, name: "Pedidos" }], edges: [] });
    expect(ok.nodes[0]?.name).toBe("Pedidos");
  });

  test("diagram changes (canvas rules and MCP) refuse names and labels with newlines", () => {
    const base: Diagram = emptyDiagram("Shop");
    let i = 0;
    const apply = (changes: DiagramChange[]) => applyChanges(base, changes, () => `id${++i}`);
    expect(refusal(() => apply([{ op: "addBlock", kind: "lambda", name: "a\nimport os" }]))).toContain("saltos de línea");
    const added = apply([{ op: "addBlock", kind: "lambda", name: "Uno" }, { op: "addBlock", kind: "sqs", name: "Dos" }]).diagram;
    const on = (changes: DiagramChange[]) => applyChanges(added, changes, () => `id${++i}`);
    expect(refusal(() => on([{ op: "updateBlock", block: "Uno", name: "x */ evil /*\n" }]))).toContain("saltos de línea");
    expect(refusal(() => on([{ op: "connect", from: "Dos", to: "Uno", label: "lee\ntodo" }]))).toContain("saltos de línea");
  });

  test("project names refuse control characters too", () => {
    expect(refusal(() => parseNameBody({ name: "Shop\nevil" }))).toContain("caracteres de control");
    expect(refusal(() => parseCreateBody({ name: "Shop\u0000" }))).toContain("caracteres de control");
    expect(parseNameBody({ name: "  Tienda  " })).toEqual({ name: "Tienda" });
  });
});
