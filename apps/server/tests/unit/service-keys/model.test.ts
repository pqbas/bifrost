import { describe, expect, test } from "bun:test";
import { SERVICE_KEY_MAX, type Diagram, type DiagramNode } from "@bifrost/shared";
import { checkRef, missingKeyWarnings, parseKeyValue } from "../../../src/features/service-keys/domain/model.js";
import { InvalidInput } from "../../../src/shared/errors.js";
import { emptyWorkspace, node } from "../../fixtures.js";

describe("service keys", () => {
  test("a key is trimmed printable ASCII up to the limit", () => {
    expect(parseKeyValue("  sk-test-123  ")).toBe("sk-test-123");
    for (const bad of ["", "   ", "a\nb", "clé", "x".repeat(SERVICE_KEY_MAX + 1), 1, undefined, null])
      expect(() => parseKeyValue(bad)).toThrow(InvalidInput);
  });

  test("refs only take plain ids, so they can't escape the keys folder", () => {
    expect(checkRef({ projectId: "p-1", nodeId: "n_2", service: "openai" }).nodeId).toBe("n_2");
    expect(() => checkRef({ projectId: "p", nodeId: "../x", service: "openai" })).toThrow(InvalidInput);
    expect(() => checkRef({ projectId: "../p", nodeId: "n", service: "openai" })).toThrow(InvalidInput);
  });

  test("every external service without a saved key blocks the deploy", () => {
    const stripe = { ...node("s", "externalService"), properties: { kind: "externalService", service: "stripe" } } as DiagramNode;
    const diagram: Diagram = { ...emptyWorkspace(), nodes: [node("x", "externalService"), stripe, node("f", "lambda")] };
    expect(missingKeyWarnings(diagram, new Set(["s"]))).toEqual([
      { message: 'Add the OpenAI API key: open External service "OpenAI" and save the key to deploy.', nodeIds: ["x"], edgeIds: [], blocksDeploy: true },
    ]);
    expect(missingKeyWarnings(diagram, new Set(["x", "s"]))).toEqual([]);
  });
});
