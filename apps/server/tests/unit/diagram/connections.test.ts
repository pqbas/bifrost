import { describe, expect, test } from "bun:test";
import {
  ACCESS_TARGETS,
  BLOCK_KINDS,
  COMPUTE_KINDS,
  checkConnection,
  deployBlockers,
  invalidConnections,
  DIAGRAM_VERSION,
  type BlockKind,
  type BlockProperties,
  type ConnectionEnd,
  type Diagram,
} from "@bifrost/shared";
import { generateTerraform } from "../../../src/features/terraform/domain/generate.js";
import { edge, node, orderPipeline } from "../../fixtures.js";

const end = (kind: BlockKind, properties?: BlockProperties): ConnectionEnd => ({ id: `${kind}-${Math.random()}`, kind, properties });
const reasonOf = (from: ConnectionEnd, to: ConnectionEnd): string => {
  const check = checkConnection(from, to);
  return check.ok ? "" : check.reason;
};

describe("connection rules", () => {
  test("the wires AWS supports map to their connection kind", () => {
    expect(checkConnection(end("apiGateway"), end("lambda"))).toEqual({ ok: true, kind: "apiRoute" });
    expect(checkConnection(end("apiGateway"), end("alb"))).toEqual({ ok: true, kind: "apiToAlb" });
    expect(checkConnection(end("alb"), end("fargate"))).toEqual({ ok: true, kind: "albTarget" });
    expect(checkConnection(end("sqs"), end("lambda"))).toEqual({ ok: true, kind: "consumeQueue" });
    expect(checkConnection(end("sns"), end("sqs"))).toEqual({ ok: true, kind: "snsSubscription" });
    expect(checkConnection(end("eventbridge"), end("stepFunctions"))).toEqual({ ok: true, kind: "eventTarget" });
    expect(checkConnection(end("s3"), end("lambda"))).toEqual({ ok: true, kind: "s3Notification" });
    expect(checkConnection(end("stepFunctions"), end("lambda"))).toEqual({ ok: true, kind: "sfnInvoke" });
  });

  test("every compute block can reach every access target", () => {
    for (const from of COMPUTE_KINDS) for (const to of ACCESS_TARGETS) expect(checkConnection(end(from), end(to))).toEqual({ ok: true, kind: "access" });
  });

  test("unsupported wires explain why in Spanish", () => {
    const same = end("lambda");
    expect(reasonOf(same, same)).toBe("Un bloque no puede conectarse consigo mismo.");
    expect(reasonOf(end("lambda"), end("apiGateway"))).toContain("API Gateway solo recibe peticiones de clientes");
    expect(reasonOf(end("dynamodb"), end("lambda"))).toContain("DynamoDB no llama a otros servicios");
    expect(reasonOf(end("rds"), end("lambda"))).toContain("RDS");
    expect(reasonOf(end("lambda"), end("ec2"))).toContain("pon un Load Balancer delante");
    expect(reasonOf(end("sqs"), end("dynamodb"))).toContain("Pon una Lambda entre ambos");
  });

  test("SNS can feed a standard queue but not a FIFO one", () => {
    expect(checkConnection(end("sns"), end("sqs", { kind: "sqs", fifo: false })).ok).toBe(true);
    expect(reasonOf(end("sns"), end("sqs", { kind: "sqs", fifo: true }))).toContain("cola FIFO");
    expect(checkConnection(end("eventbridge"), end("sqs", { kind: "sqs", fifo: true })).ok).toBe(true);
  });

  test("invalidConnections names each rejected wire by its blocks", () => {
    const d = orderPipeline();
    expect(invalidConnections(d)).toEqual([]);
    const broken = { ...d, edges: [...d.edges, edge("table", "worker"), edge("ghost", "worker")] };
    const invalid = invalidConnections(broken);
    expect(invalid.map((i) => i.edge.id)).toEqual(["table-worker"]);
    expect(invalid[0]?.arrow).toBe('DynamoDB "Orders table" -> Lambda "Process order"');
  });
});

describe("the generator uses the same rules", () => {
  test("it rejects exactly the wires the canvas rejects, with the same reason, and only those block a deploy", () => {
    const nodes = BLOCK_KINDS.map((kind) => node(kind, kind));
    const edges = BLOCK_KINDS.flatMap((from) => BLOCK_KINDS.map((to) => edge(from, to)));
    const diagram: Diagram = { version: DIAGRAM_VERSION, name: "All pairs", nodes, edges, zones: [] };
    const { warnings } = generateTerraform(diagram);
    const blockers = deployBlockers(warnings);
    const invalid = invalidConnections(diagram);
    expect(blockers.map((w) => w.edgeIds[0]).sort()).toEqual(invalid.map((i) => i.edge.id).sort());
    for (const i of invalid) expect(blockers.find((w) => w.edgeIds[0] === i.edge.id)?.message).toBe(`${i.arrow}: ${i.reason}`);
    expect(warnings.filter((w) => !w.blocksDeploy).every((w) => w.edgeIds.length === 0)).toBe(true);
  });
});
