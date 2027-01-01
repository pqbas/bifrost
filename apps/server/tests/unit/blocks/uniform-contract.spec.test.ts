import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { allowedTargets, BLOCK_KINDS, emptyDiagram, kindsOfProvider, parseBlockProperties, propertyFields, type BlockKind, type Diagram, type DiagramNode, type PropertyField } from "@bifrost/shared";
import { emptyManifest } from "../../../src/features/handoff/domain/model.js";
import { planHandoff } from "../../../src/features/handoff/domain/sync.js";
import { generateTerraform } from "../../../src/features/terraform/domain/generate.js";

const STRINGS: Record<string, string> = {
  stageName: "prod",
  healthCheckPath: "/health",
  handler: "main.run",
  image: "public.ecr.aws/docker/library/httpd:2.4",
  databaseName: "orders",
  masterUsername: "owner_user",
  userName: "owner_user",
  eventSource: "shop.orders",
  modelId: "amazon.nova-lite-v1:0",
  model: "gemini-custom",
  location: "us-central1",
  domain: "api.example.com",
  schedule: "0 9 * * 1-5",
  timeZone: "America/Lima",
  entryPoint: "run",
  serviceName: "Resend",
  baseUrl: "https://api.resend.com",
  secretName: "shop-resend-key",
};

const OVERRIDES: Partial<Record<BlockKind, Record<string, unknown>>> = {
  sqs: { fifo: false, deadLetterQueue: true, batchSize: 20, batchWindowSeconds: 5 },
  cloudRun: { serviceName: "my-cloudrun", minInstances: 1, maxInstances: 3 },
  fargate: { serviceName: "my-fargate" },
};

function sample(kind: BlockKind, name: string, field: PropertyField): unknown {
  const f = field as PropertyField & { values?: string[] };
  if (f.type === "enum") return [...f.values!].reverse().find((v) => v !== f.default);
  if (f.type === "boolean") return !f.default;
  if (f.type === "integer") {
    const [min, max] = f.range!;
    return Math.min(max, (typeof f.default === "number" ? f.default : min) + 1);
  }
  if (f.type === "keyAttribute") return { name: name === "sortKey" ? "createdAt" : "id", type: "N" };
  if (f.type === "envVars") return [{ key: "LOG_LEVEL", value: "debug" }];
  return STRINGS[name] ?? `my-${kind.toLowerCase()}`;
}

const filled = (kind: BlockKind): Record<string, unknown> => ({
  kind,
  ...Object.fromEntries(Object.entries(propertyFields(kind)).map(([name, field]) => [name, sample(kind, name, field)])),
  ...OVERRIDES[kind],
});

const nodeOf = (kind: BlockKind, properties?: Record<string, unknown>): DiagramNode =>
  ({ id: kind, kind, position: { x: 0, y: 0 }, ...(properties ? { properties } : {}) }) as DiagramNode;
const diagramOf = (nodes: DiagramNode[]): Diagram => {
  const kinds = nodes.map((n) => n.kind);
  const wires = kinds.flatMap((from) => allowedTargets(from).filter((to) => kinds.includes(to)).map((to) => [from, to] as const));
  return { ...emptyDiagram("Shop"), nodes, edges: wires.map(([source, target]) => ({ id: `${source}-${target}`, source, target })) };
};

const aws = kindsOfProvider("aws");
const awsAlone = (): Array<[string, Diagram]> => aws.map((k) => [k, { ...emptyDiagram("Shop"), nodes: [nodeOf(k)] }]);
const withProperties = (): Array<[string, Diagram]> => [
  ...BLOCK_KINDS.map((k): [string, Diagram] => [k, { ...emptyDiagram("Shop"), nodes: [nodeOf(k, filled(k))] }]),
  ["every aws block and wire", diagramOf(aws.map((k) => nodeOf(k, filled(k))))],
  ["every block of both clouds and wire", diagramOf(BLOCK_KINDS.map((k) => nodeOf(k, filled(k))))],
];

const terraform = (diagram: Diagram) => {
  const { files, warnings } = generateTerraform(diagram, { projectName: "Shop" });
  return { files: files.map(({ name, content }) => ({ name, content })), warnings };
};
const handoff = (diagram: Diagram) =>
  planHandoff({
    diagram,
    projectName: "Shop",
    snapshot: { projectFolder: "/p", codeFolder: "/p/code", manifest: emptyManifest(), folders: {}, target: { region: null, account: null } },
  }).write.writes.map(({ path, content }) => ({ path, content }));

const unparsed = () =>
  BLOCK_KINDS.flatMap((k) => {
    const parsed = parseBlockProperties(k, filled(k));
    return parsed.ok ? [] : [`${k}: ${parsed.error}`];
  });

describe("uniform block contract", () => {
  test("Terraform and warnings of each AWS block alone with default properties are byte for byte the same as before", () => {
    for (const [name, diagram] of awsAlone()) expect(terraform(diagram)).toMatchSnapshot(name);
  });

  test("handoff files of each AWS block alone with default properties are byte for byte the same as before", () => {
    for (const [name, diagram] of awsAlone()) expect(handoff(diagram)).toMatchSnapshot(name);
  });

  test("Terraform and warnings of every block with all its properties changed are byte for byte the same as before", () => {
    expect({ unparsed: unparsed() }).toEqual({ unparsed: [] });
    for (const [name, diagram] of withProperties()) expect(terraform(diagram)).toMatchSnapshot(name);
  });

  test("handoff files of every block with all its properties changed are byte for byte the same as before", () => {
    for (const [name, diagram] of withProperties()) expect(handoff(diagram)).toMatchSnapshot(name);
  });

  test("the inspector fields, types, hints, ranges, options and defaults of every block are the same as before", () => {
    for (const kind of BLOCK_KINDS) expect(propertyFields(kind)).toMatchSnapshot(kind);
  });

  test("invalid properties of every block are refused with the same validation errors as before", () => {
    for (const kind of BLOCK_KINDS) {
      const results = Object.entries(propertyFields(kind)).flatMap(([name, field]) => {
        const range = (field as { range?: readonly [number, number] }).range;
        const bad: unknown[] = ["", "Not Valid!!", -1, {}, ...(range ? [range[0] - 1, range[1] + 1, 1.5] : [])];
        return bad.map((value) => ({ name, value, result: parseBlockProperties(kind, { kind, [name]: value }) }));
      });
      const combined = [{ fifo: true, batchSize: 20 }, { batchSize: 20 }, { minInstances: 5, maxInstances: 2 }, { service: "custom" }, { service: "supabase" }, { unknownField: 1 }]
        .map((value) => ({ value, result: parseBlockProperties(kind, { kind, ...value }) }));
      expect({ results, combined }).toMatchSnapshot(kind);
    }
  });

  test("no file outside an aws/ folder uses the name awsName (offending lines is empty)", () => {
    const root = join(import.meta.dir, "../../../../..");
    const offenders = ["apps/server/src", "apps/web/src", "packages/shared/src"].flatMap((source) =>
      readdirSync(join(root, source), { recursive: true, encoding: "utf8" })
        .filter((f) => /\.tsx?$/.test(f) && !f.split("/").slice(0, -1).includes("aws"))
        .flatMap((f) =>
          readFileSync(join(root, source, f), "utf8")
            .split("\n")
            .flatMap((line, i) => (/\bawsName\b/.test(line) ? [`${source}/${f}:${i + 1}`] : [])),
        ),
    );
    expect({ offenders }).toEqual({ offenders: [] });
  });
});
