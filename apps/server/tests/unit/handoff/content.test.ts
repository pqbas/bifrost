import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseDiagram, type Diagram, type DiagramNode } from "@bifrost/shared";
import { emptyManifest } from "../../../src/features/handoff/domain/model.js";
import { planHandoff, type HandoffPlan } from "../../../src/features/handoff/domain/sync.js";
import { renderTemplate } from "../../../src/features/handoff/domain/template.js";
import { edge, emptyWorkspace, node } from "../../fixtures.js";

const withNodes = (nodes: Diagram["nodes"], edges: Diagram["edges"] = []): Diagram => ({ ...emptyWorkspace(), nodes, edges });
const template03 = (): Diagram => {
  const parsed = parseDiagram(JSON.parse(readFileSync(join(import.meta.dir, "../../../../../examples/architectures/03-sns-fanout-eventbridge-stepfunctions.json"), "utf8")));
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.diagram;
};
const withProps = (n: DiagramNode, properties: DiagramNode["properties"]): DiagramNode => ({ ...n, properties } as DiagramNode);

function plan(diagram: Diagram, target = { region: null as string | null, account: null as string | null }): HandoffPlan {
  return planHandoff({ diagram, projectName: "Shop", snapshot: { projectFolder: "/p", codeFolder: "/p/code", manifest: emptyManifest(), folders: {}, target } });
}

const fileOf = (p: HandoffPlan, path: string): string => {
  const w = p.write.writes.find((x) => x.path === path);
  if (!w) throw new Error(`missing ${path}: ${p.write.writes.map((x) => x.path).join(", ")}`);
  return w.content;
};

describe("Lambda starter per trigger", () => {
  test("SQS consumer returns partial batch failures and reads the env vars of its edges", () => {
    const p = plan(withNodes([node("q", "sqs", "Jobs"), node("w", "lambda", "Worker"), node("t", "dynamodb", "Orders")], [edge("q", "w"), edge("w", "t")]));
    const code = fileOf(p, "code/worker/index.mjs");
    expect(code).toContain('@param {import("aws-lambda").SQSEvent} event');
    expect(code).toContain("batchItemFailures.push({ itemIdentifier: record.messageId });");
    expect(code).toContain("const ORDERS_TABLE_NAME = process.env.ORDERS_TABLE_NAME;");
    expect(code).toContain("new PutCommand({ TableName: ORDERS_TABLE_NAME");
    expect(code).toContain("tras 5 intentos, pasa a la cola de mensajes fallidos");
  });

  test("FIFO consumers stop at the first failure to keep the order", () => {
    const p = plan(withNodes([withProps(node("q", "sqs", "Jobs"), { kind: "sqs", fifo: true }), node("w", "lambda", "Worker")], [edge("q", "w")]));
    expect(fileOf(p, "code/worker/index.mjs")).toContain("if (failed) {");
    expect(fileOf(p, "code/worker/event.json")).toContain('"MessageGroupId": "grupo-1"');
  });

  test("Python SQS consumer has the same contract", () => {
    const p = plan(withNodes([node("q", "sqs", "Jobs"), withProps(node("w", "lambda", "Worker"), { kind: "lambda", runtime: "python3.13", handler: "app.main" })], [edge("q", "w")]));
    const code = fileOf(p, "code/worker/app.py");
    expect(code).toContain("def main(event: dict[str, Any], context: Any) -> dict[str, Any]:");
    expect(code).toContain('return {"batchItemFailures": failures}');
    expect(code).not.toContain("import base64");
    expect(fileOf(p, "code/worker/requirements.txt")).toContain("boto3");
  });

  test("API Gateway, SNS, EventBridge, S3 and Step Functions triggers get their own event types", () => {
    const p = plan(
      withNodes(
        [
          node("api", "apiGateway", "Api"),
          node("h", "lambda", "Http"),
          node("t", "sns", "Topic"),
          node("n", "lambda", "Notified"),
          node("b", "eventbridge", "Bus"),
          node("e", "lambda", "OnEvent"),
          node("s3", "s3", "Uploads"),
          node("o", "lambda", "OnUpload"),
          node("sf", "stepFunctions", "Flow"),
          node("st", "lambda", "Step"),
        ],
        [edge("api", "h"), edge("t", "n"), edge("b", "e"), edge("s3", "o"), edge("sf", "st")],
      ),
    );
    expect(fileOf(p, "code/http/index.mjs")).toContain("APIGatewayProxyEventV2");
    expect(fileOf(p, "code/http/event.json")).toContain('"routeKey": "$default"');
    expect(fileOf(p, "code/notified/index.mjs")).toContain("SNSEvent");
    expect(fileOf(p, "code/notified/event.json")).toContain('"EventSource": "aws:sns"');
    expect(fileOf(p, "code/onevent/index.mjs")).toContain("EventBridgeEvent<string, unknown>");
    expect(fileOf(p, "code/onevent/event.json")).toContain('"source": "bifrost.app"');
    expect(fileOf(p, "code/onupload/index.mjs")).toContain("S3Event");
    expect(fileOf(p, "code/onupload/event.json")).toContain('"eventName": "ObjectCreated:Put"');
    expect(fileOf(p, "code/step/index.mjs")).toContain("return { ...input, step: { ok: true } };");
  });

  test("a Lambda with several kinds of trigger gets a generic handler that says so", () => {
    const p = plan(withNodes([node("q", "sqs", "Jobs"), node("t", "sns", "Topic"), node("w", "lambda", "Worker")], [edge("q", "w"), edge("t", "w")]));
    expect(fileOf(p, "code/worker/index.mjs")).toContain("Recibe eventos de varias fuentes (sqs, sns)");
  });
});

describe("Step Functions starter", () => {
  test("pre-fills one Task per connected Lambda with the template variable of its ARN", () => {
    const p = plan(withNodes([node("s", "stepFunctions", "Flow"), node("a", "lambda", "First"), node("b", "lambda", "Second")], [edge("s", "a"), edge("s", "b")]));
    const asl = JSON.parse(fileOf(p, "code/flow/definition.asl.json")) as { StartAt: string; States: Record<string, { Next?: string; End?: boolean; Parameters: { FunctionName: string } }> };
    expect(asl.StartAt).toBe("First");
    expect(asl.States.First?.Next).toBe("Second");
    expect(asl.States.First?.Parameters.FunctionName).toBe("${first_arn}");
    expect(asl.States.Second?.End).toBe(true);
    expect(fileOf(p, "code/flow/HANDOFF.md")).toContain("`${first_arn}`");
  });

  test("starts as a Pass state without Lambdas", () => {
    expect(fileOf(plan(withNodes([node("s", "stepFunctions", "Flow")])), "code/flow/definition.asl.json")).toContain('"Type": "Pass"');
  });
});

describe("handoff docs", () => {
  test("a Lambda doc covers identity, trigger, sample event, access, contract, local run, deploy and checklist", () => {
    const p = plan(withNodes([node("q", "sqs", "Jobs"), node("w", "lambda", "Worker"), node("t", "dynamodb", "Orders")], [edge("q", "w"), edge("w", "t")]), { region: "eu-west-1", account: "111122223333" });
    const doc = fileOf(p, "code/worker/HANDOFF.md");
    for (const heading of ["## Qué es", "## Qué la dispara", "### Evento de ejemplo", "### Variables de entorno", "### Permisos IAM", "## Contrato de salida", "## Probar en local", "## Desplegar", "## Pendientes por decidir"])
      expect(doc).toContain(heading);
    expect(doc).toContain("`arn:aws:lambda:eu-west-1:111122223333:function:shop-worker`");
    expect(doc).toContain("`shop-jobs-dlq`");
    expect(doc).toContain("| `ORDERS_TABLE_NAME` | Nombre de la tabla DynamoDB \"Orders\" | `shop-orders` |");
    expect(doc).toContain("**ConsumeFromJobs:** `sqs:ReceiveMessage`");
    expect(doc).toContain('"batchItemFailures"');
    expect(doc).toContain("- [ ] Hacer el procesamiento idempotente");
  });

  test("an HTTP Lambda doc warns about auth and the 30 s limit", () => {
    const doc = fileOf(plan(withNodes([node("api", "apiGateway", "Api"), node("h", "lambda", "Http")], [edge("api", "h")])), "code/http/HANDOFF.md");
    expect(doc).toContain("corta la petición a los 30 s");
    expect(doc).toContain("autenticación");
  });

  test("config docs cover publishers, contracts, filters, batching, patterns and keys", () => {
    const p = plan(
      withNodes(
        [node("pub", "lambda", "Publisher"), node("t", "sns", "Topic"), node("q", "sqs", "Jobs"), node("w", "lambda", "Worker"), node("b", "eventbridge", "Bus"), node("d", "dynamodb", "Table")],
        [edge("pub", "t"), edge("t", "q"), edge("q", "w"), edge("w", "d"), edge("b", "q")],
      ),
    );
    const sns = fileOf(p, "code/topic/HANDOFF.md");
    expect(sns).toContain('Lambda "Publisher", con la variable `TOPIC_TOPIC_ARN`');
    expect(sns).toContain("entrega cruda");
    expect(sns).toContain("## Filtros por suscripción");
    const sqs = fileOf(p, "code/jobs/HANDOFF.md");
    expect(sqs).toContain("en lotes de hasta 10 mensajes");
    expect(sqs).toContain("al menos 6 veces el timeout más largo");
    expect(sqs).toContain("aws sqs start-message-move-task");
    expect(sqs).toContain("El cuerpo es el evento completo de EventBridge");
    const bus = fileOf(p, "code/bus/HANDOFF.md");
    expect(bus).toContain('"source": [\n    "bifrost.app"\n  ]');
    expect(bus).toContain("aws events put-events --entries file://entries.json");
    const table = fileOf(p, "code/table/HANDOFF.md");
    expect(table).toContain("## Claves y patrones de acceso");
    expect(table).toContain("`pk` (S)");
  });

  test("the project doc lists blocks, flows, build order and links", () => {
    const doc = fileOf(plan(template03()), "HANDOFF.md");
    expect(doc).toContain('SNS "Orders topic" → SQS "Billing queue" → Lambda "Billing worker" → DynamoDB "Orders table"');
    expect(doc).toContain("[code/order-flow/HANDOFF.md](code/order-flow/HANDOFF.md)");
    const order = doc.slice(doc.indexOf("## Orden de construcción"));
    expect(order.indexOf('Decidir DynamoDB "Orders table"')).toBeLessThan(order.indexOf('Programar Lambda "Flow step"'));
    expect(order.indexOf('Programar Lambda "Flow step"')).toBeLessThan(order.indexOf('Programar Step Functions "Order flow"'));
  });

  test("Spanish prose avoids colons in the middle of a sentence", () => {
    for (const w of plan(template03()).write.writes.filter((x) => x.path.endsWith(".md"))) {
      const prose = w.content
        .replace(/```[\s\S]*?```/g, "")
        .replace(/`[^`]*`/g, "")
        .replace(/\*\*[^*]+:\*\*/g, "")
        .replace(/\]\([^)]*\)/g, "]");
      for (const line of prose.split("\n")) expect(line).not.toMatch(/: \S/);
    }
  });
});

describe("template renderer", () => {
  test("renders variables, lists, flags and inverted sections, dropping standalone tag lines", () => {
    const out = renderTemplate("a {{x}}\n{{#items}}\n- {{name}}\n{{/items}}\n{{^empty}}\nnone\n{{/empty}}\n{{#flag}}yes{{/flag}}\n", {
      x: 1,
      items: [{ name: "p" }, { name: "q" }],
      empty: [],
      flag: true,
    }, (v) => v);
    expect(out).toBe("a 1\n- p\n- q\nnone\nyes\n");
  });

  test("escapes every variable unless it is marked raw with {{&name}}", () => {
    const out = renderTemplate("{{v}} {{&v}}", { v: "<b>" }, (v) => v.replace("<", "&lt;"));
    expect(out).toBe("&lt;b> <b>");
  });
});
