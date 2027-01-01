import { describe, expect, test } from "bun:test";
import { BLOCK_KINDS, checkConnection, cloudOfKind, parseDiagram, runTargets, type BlockKind, type ConnectionKind, type Diagram } from "@bifrost/shared";
import { edge, emptyWorkspace, node } from "../../../fixtures.js";

const COMPUTE: BlockKind[] = ["cloudRun", "cloudFunctions"];

const TABLE: Array<[BlockKind[], BlockKind[], ConnectionKind]> = [
  [["gcpApiGateway"], COMPUTE, "gatewayBackend"],
  [["cloudLoadBalancing"], COMPUTE, "balancerBackend"],
  [COMPUTE, ["firestore", "cloudSql", "memorystore", "cloudStorage", "pubsub", "workflows", "vertexAi", "externalService"], "access"],
  [["pubsub"], COMPUTE, "pubsubPush"],
  [["pubsub", "cloudStorage"], ["eventarc"], "eventarcSource"],
  [["eventarc"], [...COMPUTE, "workflows"], "eventarcTarget"],
  [["cloudScheduler"], [...COMPUTE, "pubsub", "workflows"], "schedulerTarget"],
  [["workflows"], [...COMPUTE, "pubsub", "firestore", "vertexAi"], "access"],
];

const ALLOWED = new Map(TABLE.flatMap(([froms, tos, kind]) => froms.flatMap((from) => tos.map((to) => [`${from}->${to}`, kind] as const))));

const check = (from: BlockKind, to: BlockKind) => checkConnection({ id: "a", kind: from }, { id: "b", kind: to });
const reason = (from: BlockKind, to: BlockKind): string => {
  const result = check(from, to);
  return result.ok ? "" : result.reason;
};

describe("wires that touch Google Cloud", () => {
  test("exactly the pairs of the table are accepted, with their kind", () => {
    for (const from of BLOCK_KINDS)
      for (const to of BLOCK_KINDS) {
        if (cloudOfKind(from) !== "gcp" && cloudOfKind(to) !== "gcp") continue;
        const kind = ALLOWED.get(`${from}->${to}`);
        const result = check(from, to);
        expect([from, to, result.ok ? result.kind : null]).toEqual([from, to, kind ?? null]);
      }
  });

  test("the reason says why and where the arrow can go", () => {
    expect(reason("cloudRun", "lambda")).toBe("Cloud Run is in Google Cloud and Lambda is in AWS. Blocks in different clouds can't be connected.");
    expect(reason("eventarc", "externalService")).toBe("Eventarc can't connect to External service. In Google Cloud it only connects to Cloud Run, Cloud Functions or Workflows.");
    expect(reason("externalService", "cloudRun")).toBe("External service doesn't call other services. Draw the arrow to it from Cloud Run or Cloud Functions.");
  });

  test("a wire with no AWS block never names AWS", () => {
    const kinds = BLOCK_KINDS.filter((k) => cloudOfKind(k) !== "aws");
    for (const from of kinds) for (const to of kinds) expect(reason(from, to)).not.toMatch(/AWS|Lambda|Fargate|EC2/);
  });
});

describe("zones and clouds of a diagram", () => {
  const zone = { id: "z", title: "Google Cloud", position: { x: 0, y: 0 }, width: 400, height: 300 };

  test("a zone keeps its provider, and an unknown one is refused", () => {
    const parsed = parseDiagram({ ...emptyWorkspace(), zones: [{ ...zone, provider: "gcp" }, { ...zone, id: "y" }] });
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.diagram.zones).toEqual([{ ...zone, provider: "gcp" }, { ...zone, id: "y" }]);
    expect(parseDiagram({ ...emptyWorkspace(), zones: [{ ...zone, provider: "azure" }] })).toEqual({ ok: false, error: "invalid zones" });
  });

  test("the targets of a run are the clouds drawn plus the clouds with resources", () => {
    const google: Diagram = { ...emptyWorkspace(), nodes: [node("r", "cloudRun"), node("x", "externalService")], edges: [edge("r", "x")] };
    const aws = [{ type: "aws_sqs_queue" }];
    expect(runTargets("deploy", emptyWorkspace(), [])).toEqual(["aws"]);
    expect(runTargets("deploy", google, [])).toEqual(["gcp"]);
    expect(runTargets("deploy", google, aws)).toEqual(["aws", "gcp"]);
    expect(runTargets("destroy", google, aws)).toEqual(["aws"]);
    expect(runTargets("destroy", google, [{ type: "random_password" }])).toEqual([]);
  });
});
