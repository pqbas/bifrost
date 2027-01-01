import { describe, expect, test } from "bun:test";
import { connectionProblem } from "../src/canvas/connection-rules";
import { block, wire, zone } from "./helpers";

const nodes = [
  block("api", "apiGateway"),
  block("fn", "lambda"),
  block("queue", "sqs"),
  block("fifo", "sqs", { properties: { kind: "sqs", fifo: true } }),
  block("topic", "sns"),
  block("table", "dynamodb"),
  block("vm", "ec2"),
  block("task", "fargate"),
  block("run", "cloudRun"),
  block("jobs", "pubsub"),
  block("ai", "vertexAi"),
  zone("z"),
];

describe("connectionProblem", () => {
  test("accepts wires that exist in AWS", () => {
    expect(connectionProblem(nodes, [], "api", "fn")).toBeNull();
    expect(connectionProblem(nodes, [], "queue", "fn")).toBeNull();
    expect(connectionProblem(nodes, [], "topic", "queue")).toBeNull();
    expect(connectionProblem(nodes, [], "fn", "table")).toBeNull();
  });

  test("only blocks connect, never zones or missing nodes", () => {
    expect(connectionProblem(nodes, [], "z", "fn")).toBe("Only blocks can be connected.");
    expect(connectionProblem(nodes, [], "fn", "z")).toBe("Only blocks can be connected.");
    expect(connectionProblem(nodes, [], "fn", "ghost")).toBe("Only blocks can be connected.");
  });

  test("refuses a duplicate wire in the same direction but allows the reverse when AWS has it", () => {
    const edges = [wire("e1", "fn", "table")];
    expect(connectionProblem(nodes, edges, "fn", "table")).toBe("These blocks are already connected.");
    expect(connectionProblem(nodes, [wire("e2", "fn", "queue")], "queue", "fn")).toBeNull();
  });

  test("refuses a block wired to itself", () => {
    expect(connectionProblem(nodes, [], "fn", "fn")).toBe("A block can't connect to itself.");
  });

  test("explains why an unsupported direction is refused", () => {
    expect(connectionProblem(nodes, [], "fn", "api")).toContain("API Gateway only receives requests from clients");
    expect(connectionProblem(nodes, [], "queue", "table")).toContain("SQS can only deliver messages to a Lambda");
    expect(connectionProblem(nodes, [], "table", "fn")).toContain("DynamoDB doesn't call other services");
    expect(connectionProblem(nodes, [], "vm", "task")).toBe("To call Fargate, put a Load Balancer in front.");
  });

  test("applies the Google Cloud rules and never joins two clouds", () => {
    expect(connectionProblem(nodes, [], "run", "jobs")).toBeNull();
    expect(connectionProblem(nodes, [], "jobs", "run")).toBeNull();
    expect(connectionProblem(nodes, [], "ai", "run")).toBe("Vertex AI doesn't call other services. Draw the arrow to it from Cloud Run, Cloud Functions or Workflows.");
    expect(connectionProblem(nodes, [], "run", "fn")).toContain("Blocks in different clouds can't be connected.");
  });

  test("applies property-dependent rules, so SNS never feeds a FIFO queue", () => {
    expect(connectionProblem(nodes, [], "topic", "fifo")).toContain("FIFO queue");
  });
});
