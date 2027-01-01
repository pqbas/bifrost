import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { allowedTargets, BLOCK_KINDS, cloudOfKind, emptyDiagram, kindsOfProvider, type BlockKind, type Diagram, type DiagramNode } from "@bifrost/shared";
import { generateTerraform } from "../../../src/features/terraform/domain/generate.js";
import { terraformBin, TerraformValidator, VALIDATE_TIMEOUT_MS } from "../../terraform-validator.js";

const nodeOf = (kind: BlockKind, id: string = kind): DiagramNode => ({
  id,
  kind,
  position: { x: 0, y: 0 },
  ...(kind === "cloudLoadBalancing" ? { properties: { kind, domain: "api.example.com" } } : {}),
});

const diagramOf = (nodes: DiagramNode[], wires: Array<[string, string]> = []): Diagram => ({
  ...emptyDiagram("Google check"),
  nodes,
  edges: wires.map(([source, target], i) => ({ id: `e${i}`, source, target })),
});

const google = kindsOfProvider("gcp");
const wires = google.flatMap((from) => allowedTargets(from).map((to): [BlockKind, BlockKind] => [from, to]));
const everyKind = BLOCK_KINDS.filter((k) => cloudOfKind(k) !== "aws");

const cases: Array<[string, Diagram]> = [
  ...everyKind.map((k): [string, Diagram] => [k, diagramOf(k === "externalService" ? [nodeOf(k), nodeOf("pubsub")] : [nodeOf(k)])]),
  ...wires.map(([from, to]): [string, Diagram] => [`${from} to ${to}`, diagramOf([nodeOf(from), nodeOf(to)], [[from, to]])]),
  ["every block and wire", diagramOf(everyKind.map((k) => nodeOf(k)), wires)],
  ["a service and a workflow that call each other", diagramOf([nodeOf("cloudRun"), nodeOf("workflows")], [["cloudRun", "workflows"], ["workflows", "cloudRun"]])],
  [
    "both clouds with one external service",
    diagramOf([nodeOf("lambda"), nodeOf("cloudRun"), nodeOf("externalService")], [["lambda", "externalService"], ["cloudRun", "externalService"]]),
  ],
  [
    "several targets behind each entry and trigger",
    diagramOf(
      [nodeOf("gcpApiGateway"), nodeOf("cloudLoadBalancing"), nodeOf("cloudScheduler"), nodeOf("eventarc"), nodeOf("pubsub"), nodeOf("cloudStorage"), nodeOf("cloudRun", "r1"), nodeOf("cloudRun", "r2"), nodeOf("cloudFunctions")],
      ["gcpApiGateway", "cloudLoadBalancing", "cloudScheduler", "eventarc"].flatMap((from) => ["r1", "r2", "cloudFunctions"].map((to): [string, string] => [from, to])).concat([["pubsub", "eventarc"], ["cloudStorage", "eventarc"]]),
    ),
  ],
];

describe.skipIf(!terraformBin)("Google Cloud Terraform passes terraform validate offline", () => {
  let root = "";
  let validator: TerraformValidator;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "bifrost-tf-google-"));
    validator = new TerraformValidator(root);
  });
  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  cases.forEach(([name, diagram], i) => {
    test.concurrent(
      name,
      async () => {
        const dir = join(root, String(i));
        await mkdir(dir, { recursive: true });
        for (const file of generateTerraform(diagram).files) await Bun.write(join(dir, file.name), file.content);
        expect(await validator.validate(dir)).toContain("Success");
      },
      VALIDATE_TIMEOUT_MS,
    );
  });
});
