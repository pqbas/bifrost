import { describe, expect, test } from "bun:test";
import {
  defaultVisibilityTimeout,
  lambdaSettings,
  parseDiagram,
  physicalName,
  sqsSettings,
  validateProperties,
  type Diagram,
} from "@bifrost/shared";
import { orderPipeline } from "#tests/fixtures.js";

const withProperties = (id: string, properties: unknown): unknown => {
  const d = orderPipeline();
  return { ...d, nodes: d.nodes.map((n) => (n.id === id ? { ...n, properties } : n)) };
};

const parsedNode = (input: unknown, id: string): Diagram["nodes"][number] | undefined => {
  const r = parseDiagram(input);
  if (!r.ok) throw new Error(r.error);
  return r.diagram.nodes.find((n) => n.id === id);
};

describe("parsing block properties", () => {
  test("diagrams without properties still parse and resolve to defaults", () => {
    const node = parsedNode(orderPipeline(), "web");
    expect(node?.properties).toBeUndefined();
    expect(lambdaSettings(undefined)).toEqual({ runtime: "nodejs22.x", handler: "index.handler", memoryMb: 512, timeoutSeconds: 30, environment: [] });
  });

  test("valid properties survive and unknown fields are dropped", () => {
    const node = parsedNode(withProperties("web", { kind: "lambda", memoryMb: 1024, junk: true }), "web");
    expect(node?.properties).toEqual({ kind: "lambda", memoryMb: 1024 });
  });

  test("properties of another kind are rejected", () => {
    const r = parseDiagram(withProperties("web", { kind: "sqs", fifo: true }));
    expect(r).toEqual({ ok: false, error: 'node web: properties.kind must be "lambda"' });
  });

  test("wrong types and out-of-range values are rejected", () => {
    expect(parseDiagram(withProperties("web", { kind: "lambda", memoryMb: "big" })).ok).toBe(false);
    expect(parseDiagram(withProperties("web", { kind: "lambda", timeoutSeconds: 901 })).ok).toBe(false);
    expect(parseDiagram(withProperties("queue", { kind: "sqs", fifo: true, queueName: "orders" })).ok).toBe(false);
  });
});

describe("validating block properties", () => {
  test("FIFO queue names must end in .fifo and standard ones must not", () => {
    expect(validateProperties({ kind: "sqs", fifo: true, queueName: "jobs" }).queueName).toContain(".fifo");
    expect(validateProperties({ kind: "sqs", queueName: "jobs.fifo" }).queueName).toContain("FIFO");
    expect(validateProperties({ kind: "sqs", fifo: true, queueName: "jobs.fifo" })).toEqual({});
  });

  test("Lambda names, handler and env vars follow AWS rules", () => {
    const errors = validateProperties({
      kind: "lambda",
      functionName: "bad name",
      handler: "index",
      memoryMb: 64,
      environment: [{ key: "A", value: "1" }, { key: "A", value: "2" }, { key: "AWS_REGION", value: "x" }, { key: "1X", value: "" }],
    });
    expect(Object.keys(errors).sort()).toEqual(["environment.1.key", "environment.2.key", "environment.3.key", "functionName", "handler", "memoryMb"]);
  });

  test("DynamoDB sort key must differ from the partition key", () => {
    expect(validateProperties({ kind: "dynamodb", sortKey: { name: "pk", type: "S" } })["sortKey.name"]).toBeDefined();
    expect(validateProperties({ kind: "dynamodb", tableName: "ab" }).tableName).toBeDefined();
  });

  test("API Gateway stage is $default or a simple name", () => {
    expect(validateProperties({ kind: "apiGateway", stageName: "$default" })).toEqual({});
    expect(validateProperties({ kind: "apiGateway", stageName: "pro d" }).stageName).toBeDefined();
  });
});

describe("physical names and derived defaults", () => {
  test("derive from project and block unless overridden", () => {
    expect(physicalName(undefined, "create_order", "shop")).toBe("shop-create-order");
    expect(physicalName({ kind: "sqs", fifo: true }, "jobs", "shop")).toBe("shop-jobs.fifo");
    expect(physicalName({ kind: "lambda", functionName: "fn" }, "create_order", "shop")).toBe("fn");
  });

  test("visibility timeout defaults to six times the slowest consumer", () => {
    expect(defaultVisibilityTimeout([])).toBe(180);
    expect(defaultVisibilityTimeout([100, 20])).toBe(600);
    expect(sqsSettings({ kind: "sqs", fifo: true }).fifo).toBe(true);
  });
});

describe("properties of the new services", () => {
  const diagramWith = (kind: string, properties: unknown): unknown => ({
    version: 1,
    name: "x",
    nodes: [{ id: "n", kind, position: { x: 0, y: 0 }, properties }],
    edges: [],
    zones: [],
  });

  test("valid properties round-trip through the parser", () => {
    const cases: Array<[string, Record<string, unknown>]> = [
      ["ec2", { kind: "ec2", instanceType: "t4g.micro", appPort: 8080, openToInternet: true }],
      ["fargate", { kind: "fargate", image: "public.ecr.aws/docker/library/httpd:2.4", size: "512/1024", desiredCount: 0 }],
      ["alb", { kind: "alb", loadBalancerName: "front", listenerPort: 8080, healthCheckPath: "/health" }],
      ["rds", { kind: "rds", engineVersion: "16", instanceClass: "db.t3.micro", allocatedStorageGb: 30, databaseName: "orders", masterUsername: "owner" }],
      ["redis", { kind: "redis", clusterId: "sessions", nodeType: "cache.t3.micro" }],
      ["s3", { kind: "s3", bucketName: "my-bucket-123", versioning: true }],
      ["sns", { kind: "sns", topicName: "orders" }],
      ["eventbridge", { kind: "eventbridge", busName: "app", eventSource: "com.example.orders" }],
      ["stepFunctions", { kind: "stepFunctions", stateMachineName: "flow", workflowType: "EXPRESS" }],
      ["textract", { kind: "textract" }],
      ["bedrock", { kind: "bedrock", modelId: "us.anthropic.claude-haiku-4-5-20251001-v1:0" }],
    ];
    for (const [kind, properties] of cases) expect(parsedNode(diagramWith(kind, properties), "n")?.properties).toEqual(properties as never);
  });

  test("invalid values are rejected with field messages", () => {
    expect(validateProperties({ kind: "rds", masterUsername: "postgres" }).masterUsername).toContain("reserves");
    expect(validateProperties({ kind: "redis", clusterId: "Bad_Name" }).clusterId).toBeDefined();
    expect(validateProperties({ kind: "s3", bucketName: "Has.Upper" }).bucketName).toBeDefined();
    expect(validateProperties({ kind: "alb", loadBalancerName: "a".repeat(33) }).loadBalancerName).toBeDefined();
    expect(validateProperties({ kind: "ec2", appPort: 70000 }).appPort).toBeDefined();
    expect(validateProperties({ kind: "eventbridge", busName: "default" }).busName).toBeDefined();
    expect(validateProperties({ kind: "bedrock", modelId: "not a model" }).modelId).toBeDefined();
    expect(parseDiagram(diagramWith("fargate", { kind: "fargate", size: "300/300" })).ok).toBe(false);
  });

  test("physical names honor the per-kind override", () => {
    expect(physicalName({ kind: "rds", instanceIdentifier: "main-db" }, "db", "p")).toBe("main-db");
    expect(physicalName({ kind: "textract" }, "ocr", "p")).toBe("p-ocr");
  });
});
