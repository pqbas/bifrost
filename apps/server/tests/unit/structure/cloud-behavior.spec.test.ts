import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { allowedTargets, BLOCK_KINDS, checkConnection, cloudOfKind, emptyDiagram, kindsOfProvider, parseDiagram, type BlockKind, type Diagram, type DiagramNode } from "@bifrost/shared";
import { emptyManifest } from "../../../src/features/handoff/domain/model.js";
import { planHandoff } from "../../../src/features/handoff/domain/sync.js";
import { generateTerraform } from "../../../src/features/terraform/domain/generate.js";

const EXAMPLES = join(import.meta.dir, "../../../../../examples/architectures");

const nodeOf = (kind: BlockKind): DiagramNode => ({
  id: kind,
  kind,
  position: { x: 0, y: 0 },
  ...(kind === "cloudLoadBalancing" ? { properties: { kind, domain: "api.example.com" } } : {}),
});
const diagramOf = (kinds: BlockKind[], wires: Array<[BlockKind, BlockKind]> = []): Diagram => ({
  ...emptyDiagram("Shop"),
  nodes: kinds.map((k) => nodeOf(k)),
  edges: wires.map(([source, target], i) => ({ id: `e${i}`, source, target })),
});
const wiresOf = (kinds: BlockKind[]): Array<[BlockKind, BlockKind]> =>
  kinds.flatMap((from) => allowedTargets(from).filter((to) => kinds.includes(to)).map((to): [BlockKind, BlockKind] => [from, to]));

const google = kindsOfProvider("gcp");
const everyGoogle = BLOCK_KINDS.filter((k) => cloudOfKind(k) !== "aws");
const both = [...BLOCK_KINDS];

const examples = readdirSync(EXAMPLES)
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f): [string, Diagram] => {
    const raw = JSON.parse(readFileSync(join(EXAMPLES, f), "utf8")) as { diagram?: unknown };
    const parsed = parseDiagram(raw.diagram ?? raw);
    if (!parsed.ok) throw new Error(`${f}: ${parsed.error}`);
    return [f, parsed.diagram];
  });

const cases: Array<[string, Diagram]> = [
  ["empty", emptyDiagram("Shop")],
  ...google.map((k): [string, Diagram] => [k, diagramOf([k])]),
  ["every google block and wire", diagramOf(everyGoogle, wiresOf(everyGoogle))],
  ["both clouds, every block and wire", diagramOf(both, wiresOf(both))],
  ["both clouds with one external service", diagramOf(["lambda", "cloudRun", "externalService"], [["lambda", "externalService"], ["cloudRun", "externalService"]])],
];

describe("behavior stays the same", () => {
  test("Terraform for Google, both clouds, empty and leftovers is byte for byte the same as before", () => {
    const out = (diagram: Diagram, options?: Parameters<typeof generateTerraform>[1]) => {
      const { files, warnings } = generateTerraform(diagram, options);
      return { files: files.map(({ name, content }) => ({ name, content })), warnings };
    };
    for (const [name, diagram] of cases) expect(out(diagram)).toMatchSnapshot(name);
    for (const clouds of [["aws"], ["gcp"], ["aws", "gcp"]] as const) {
      expect(out(emptyDiagram("Shop"), { clouds: [...clouds], trackedTypes: ["google_api_gateway_gateway", "aws_sqs_queue"] })).toMatchSnapshot(`leftovers ${clouds.join("+")}`);
    }
  });

  test("handoff files, starter code and docs are byte for byte the same as before", () => {
    for (const [name, diagram] of [...examples, ...cases]) {
      const plan = planHandoff({
        diagram,
        projectName: "Shop",
        snapshot: { projectFolder: "/p", codeFolder: "/p/code", manifest: emptyManifest(), folders: {}, target: { region: null, account: null } },
      });
      expect(plan.write.writes.map(({ path, content }) => ({ path, content }))).toMatchSnapshot(name);
    }
  });

  test("every pair of blocks is allowed or refused with the same kind and reason as before", () => {
    const pairs = BLOCK_KINDS.flatMap((from) =>
      BLOCK_KINDS.map((to) => `${from}->${to}: ${JSON.stringify(checkConnection({ id: "a", kind: from }, { id: "b", kind: to }))}`),
    ).sort();
    expect(pairs).toMatchSnapshot();
  });
});
