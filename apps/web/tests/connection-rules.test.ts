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
    expect(connectionProblem(nodes, [], "z", "fn")).toBe("Solo los bloques se conectan entre sí.");
    expect(connectionProblem(nodes, [], "fn", "z")).toBe("Solo los bloques se conectan entre sí.");
    expect(connectionProblem(nodes, [], "fn", "ghost")).toBe("Solo los bloques se conectan entre sí.");
  });

  test("refuses a duplicate wire in the same direction but allows the reverse when AWS has it", () => {
    const edges = [wire("e1", "fn", "table")];
    expect(connectionProblem(nodes, edges, "fn", "table")).toBe("Estos bloques ya están conectados.");
    expect(connectionProblem(nodes, [wire("e2", "fn", "queue")], "queue", "fn")).toBeNull();
  });

  test("refuses a block wired to itself", () => {
    expect(connectionProblem(nodes, [], "fn", "fn")).toBe("Un bloque no puede conectarse consigo mismo.");
  });

  test("explains why an unsupported direction is refused", () => {
    expect(connectionProblem(nodes, [], "fn", "api")).toContain("API Gateway solo recibe peticiones de clientes");
    expect(connectionProblem(nodes, [], "queue", "table")).toContain("SQS solo puede entregar mensajes a una Lambda");
    expect(connectionProblem(nodes, [], "table", "fn")).toContain("DynamoDB no llama a otros servicios");
    expect(connectionProblem(nodes, [], "vm", "task")).toBe("Para llamar a Fargate pon un Load Balancer delante.");
  });

  test("applies property-dependent rules, so SNS never feeds a FIFO queue", () => {
    expect(connectionProblem(nodes, [], "topic", "fifo")).toContain("cola FIFO");
  });
});
