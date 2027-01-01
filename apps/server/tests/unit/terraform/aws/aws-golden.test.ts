import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "bun:test";
import { emptyDiagram, parseDiagram, type Diagram } from "@bifrost/shared";
import { generateTerraform } from "../../../../src/features/terraform/domain/generate.js";

const EXAMPLES = join(import.meta.dir, "../../../../../../examples/architectures");

function example(file: string): Diagram {
  const raw = JSON.parse(readFileSync(join(EXAMPLES, file), "utf8")) as { diagram?: unknown };
  const parsed = parseDiagram(raw.diagram ?? raw);
  if (!parsed.ok) throw new Error(`${file}: ${parsed.error}`);
  return parsed.diagram;
}

const at = { x: 0, y: 0 };
const withExternalService: Diagram = {
  ...emptyDiagram("Keys"),
  nodes: [
    { id: "fn", kind: "lambda", position: at, name: "Worker" },
    { id: "ai", kind: "externalService", position: at, properties: { kind: "externalService", service: "openai" } },
    { id: "idle", kind: "externalService", position: at, properties: { kind: "externalService", service: "neon" } },
  ],
  edges: [
    { id: "e1", source: "fn", target: "ai" },
    { id: "e2", source: "ai", target: "fn" },
  ],
};

const cases: Array<[string, Diagram]> = [
  ...readdirSync(EXAMPLES).filter((f) => f.endsWith(".json")).sort().map((f): [string, Diagram] => [f, example(f)]),
  ["empty", emptyDiagram()],
  ["external service", withExternalService],
];

test.each(cases)("aws terraform stays byte for byte the same: %s", (_name, diagram) => {
  const { files, warnings } = generateTerraform(diagram);
  expect({ files: files.map(({ name, content }) => ({ name, content })), warnings }).toMatchSnapshot();
});
