import { describe, expect, test } from "bun:test";
import type { Diagram, DiagramNode, TerraformFile } from "@bifrost/shared";
import { saveDiagram } from "../../../src/features/diagram/services/diagram.js";
import { getHandoff } from "../../../src/features/handoff/services/handoff.js";
import { FakeDiagramRepository, FakeProjectRepository, FakeUnitOfWork, project } from "../../fakes.js";
import { edge, emptyWorkspace, node } from "../../fixtures.js";

const withNodes = (nodes: Diagram["nodes"], edges: Diagram["edges"] = []): Diagram => ({ ...emptyWorkspace(), name: "Shop", nodes, edges });
const withProps = (n: DiagramNode, properties: DiagramNode["properties"]): DiagramNode => ({ ...n, properties } as DiagramNode);
const newUow = () => new FakeUnitOfWork(new FakeProjectRepository([project("p1", "Shop")]), new FakeDiagramRepository());
const mainTf = (uow: FakeUnitOfWork): string => uow.terraformFiles.stored.get("p1")?.find((f: TerraformFile) => f.name === "main.tf")?.content ?? "";

describe("scaffolding", () => {
  test("a code block gets a working starter, a sample event and a handoff doc on first save", async () => {
    const uow = newUow();
    await saveDiagram(uow, "p1", withNodes([node("w", "lambda", "Worker")]));
    const files = uow.handoff.files("p1");
    expect(Object.keys(files).sort()).toEqual(["HANDOFF.md", "code/worker/HANDOFF.md", "code/worker/event.json", "code/worker/index.mjs", "code/worker/package.json"]);
    expect(files["code/worker/index.mjs"]).toContain("export const handler = async (event)");
    expect(files["code/worker/index.mjs"]).toContain('return { statusCode: 200, body: "ok" };');
  });

  test("config blocks get only a handoff doc", async () => {
    const uow = newUow();
    await saveDiagram(uow, "p1", withNodes([node("t", "sns", "Topic"), node("q", "sqs", "Jobs"), node("b", "eventbridge", "Bus"), node("d", "dynamodb", "Table")]));
    expect(Object.keys(uow.handoff.files("p1")).sort()).toEqual(["HANDOFF.md", "code/bus/HANDOFF.md", "code/jobs/HANDOFF.md", "code/table/HANDOFF.md", "code/topic/HANDOFF.md"]);
  });

  test("an edited file is never overwritten, while untouched starter files follow the diagram", async () => {
    const uow = newUow();
    await saveDiagram(uow, "p1", withNodes([node("w", "lambda", "Worker"), node("f", "lambda", "Free")]));
    uow.handoff.edit("p1", "code/worker/index.mjs", "export const handler = async () => 'mine';\n");
    await saveDiagram(uow, "p1", withNodes([node("q", "sqs", "Jobs"), node("w", "lambda", "Worker"), node("f", "lambda", "Free")], [edge("q", "w"), edge("q", "f")]));
    const files = uow.handoff.files("p1");
    expect(files["code/worker/index.mjs"]).toBe("export const handler = async () => 'mine';\n");
    expect(files["code/free/index.mjs"]).toContain("@param {import(\"aws-lambda\").SQSEvent} event");
    expect(files["code/free/index.mjs"]).toContain("return { batchItemFailures };");
    expect(files["code/worker/event.json"]).toContain('"eventSource": "aws:sqs"');
  });

  test("a starter file the engineer deleted is not recreated", async () => {
    const uow = newUow();
    await saveDiagram(uow, "p1", withNodes([node("w", "lambda", "Worker")]));
    uow.handoff.edit("p1", "code/worker/package.json", null);
    await saveDiagram(uow, "p1", withNodes([withProps(node("w", "lambda", "Worker"), { kind: "lambda", memoryMb: 1024 })]));
    expect(uow.handoff.files("p1")["code/worker/package.json"]).toBeUndefined();
  });

  test("switching runtime replaces an untouched starter and keeps an edited one", async () => {
    const uow = newUow();
    await saveDiagram(uow, "p1", withNodes([node("a", "lambda", "Pristine"), node("b", "lambda", "Edited")]));
    uow.handoff.edit("p1", "code/edited/index.mjs", "export const handler = async () => 1;\n");
    const python = { kind: "lambda", runtime: "python3.13" } as const;
    await saveDiagram(uow, "p1", withNodes([withProps(node("a", "lambda", "Pristine"), python), withProps(node("b", "lambda", "Edited"), python)]));
    const files = uow.handoff.files("p1");
    expect(files["code/pristine/index.mjs"]).toBeUndefined();
    expect(files["code/pristine/index.py"]).toContain("def handler(event: Any, context: Any)");
    expect(files["code/edited/index.mjs"]).toBe("export const handler = async () => 1;\n");
    expect(files["code/edited/index.py"]).toBeDefined();
  });

  test("renaming a block keeps its folder, so Terraform keeps reading the same code", async () => {
    const uow = newUow();
    await saveDiagram(uow, "p1", withNodes([node("w", "lambda", "Worker")]));
    await saveDiagram(uow, "p1", withNodes([node("w", "lambda", "Billing worker")]));
    expect(Object.keys(uow.handoff.files("p1")).some((p) => p.startsWith("code/billing-worker/"))).toBe(false);
    expect(mainTf(uow)).toContain('resource "aws_lambda_function" "billing_worker"');
    expect(mainTf(uow)).toMatch(/source_dir += "\$\{path\.module\}\/\$\{var\.code_dir\}\/worker"/);
  });

  test("a removed block leaves its folder only when someone edited it", async () => {
    const uow = newUow();
    await saveDiagram(uow, "p1", withNodes([node("a", "lambda", "Untouched"), node("b", "lambda", "Edited"), node("q", "sqs", "Jobs")]));
    uow.handoff.edit("p1", "code/edited/index.mjs", "export const handler = async () => 2;\n");
    await saveDiagram(uow, "p1", withNodes([]));
    const files = uow.handoff.files("p1");
    expect(Object.keys(files).filter((p) => p.startsWith("code/untouched/") || p.startsWith("code/jobs/"))).toEqual([]);
    expect(files["code/edited/index.mjs"]).toBe("export const handler = async () => 2;\n");
    expect(files["code/edited/HANDOFF.md"]).toContain("ya no está en el diagrama");
    expect((await getHandoff(uow, "p1")).orphans.map((o) => o.slug)).toEqual(["edited"]);
  });

  test("a new block never takes the folder of a removed one", async () => {
    const uow = newUow();
    await saveDiagram(uow, "p1", withNodes([node("a", "lambda", "Worker")]));
    uow.handoff.edit("p1", "code/worker/index.mjs", "export const handler = async () => 3;\n");
    await saveDiagram(uow, "p1", withNodes([node("b", "lambda", "Worker")]));
    expect(uow.handoff.files("p1")["code/worker/index.mjs"]).toBe("export const handler = async () => 3;\n");
    expect(uow.handoff.files("p1")["code/worker-2/index.mjs"]).toContain("export const handler");
  });
});

describe("placeholder detection", () => {
  test("a block is a placeholder until its entry file changes", async () => {
    const uow = newUow();
    await saveDiagram(uow, "p1", withNodes([node("w", "lambda", "Worker"), node("s", "stepFunctions", "Flow"), node("e", "ec2", "Box")]));
    const before = await getHandoff(uow, "p1");
    expect(before.blocks.map((b) => [b.slug, b.placeholder])).toEqual([
      ["worker", true],
      ["flow", true],
      ["box", true],
    ]);
    uow.handoff.edit("p1", "code/worker/event.json", '{"id":"otro"}\n');
    expect((await getHandoff(uow, "p1")).blocks.find((b) => b.slug === "worker")?.placeholder).toBe(true);
    uow.handoff.edit("p1", "code/worker/index.mjs", "export const handler = async () => 4;\n");
    uow.handoff.edit("p1", "code/flow/definition.asl.json", '{"StartAt":"A","States":{"A":{"Type":"Succeed"}}}\n');
    const after = await getHandoff(uow, "p1");
    expect(after.blocks.find((b) => b.slug === "worker")?.placeholder).toBe(false);
    expect(after.blocks.find((b) => b.slug === "flow")?.placeholder).toBe(false);
    expect(after.blocks.find((b) => b.slug === "worker")?.doc).toContain("código propio del equipo");
  });

  test("Fargate is a placeholder while it runs the default image", async () => {
    const uow = newUow();
    await saveDiagram(uow, "p1", withNodes([node("f", "fargate", "Web")]));
    expect((await getHandoff(uow, "p1")).blocks[0]?.placeholder).toBe(true);
    await saveDiagram(uow, "p1", withNodes([withProps(node("f", "fargate", "Web"), { kind: "fargate", image: "123456789012.dkr.ecr.us-east-1.amazonaws.com/web:v1" })]));
    expect((await getHandoff(uow, "p1")).blocks[0]?.placeholder).toBe(false);
  });

  test("config blocks are never placeholders", async () => {
    const uow = newUow();
    await saveDiagram(uow, "p1", withNodes([node("q", "sqs", "Jobs")]));
    expect((await getHandoff(uow, "p1")).blocks[0]).toMatchObject({ mode: "config", placeholder: false, entryFile: null });
  });
});

describe("terraform reads code from the folder", () => {
  test("a missing handler file becomes a warning on the block", async () => {
    const uow = newUow();
    await saveDiagram(uow, "p1", withNodes([node("w", "lambda", "Worker")]));
    uow.handoff.edit("p1", "code/worker/index.mjs", null);
    await saveDiagram(uow, "p1", withNodes([withProps(node("w", "lambda", "Worker"), { kind: "lambda", memoryMb: 256 })]));
    expect(mainTf(uow)).toContain("WARNING: Lambda \"Worker\": code/worker/ has no index.mjs or index.js or index.cjs");
  });

  test("an EC2 user data joins the env file of its connections with the script of its folder", async () => {
    const uow = newUow();
    await saveDiagram(uow, "p1", withNodes([node("e", "ec2", "Box"), node("b", "s3", "Files")], [edge("e", "b")]));
    const main = mainTf(uow).replace(/ {2,}/g, " ");
    expect(main).toContain('file("${path.module}/${var.code_dir}/box/user-data.sh")');
    expect(main).toContain("FILES_BUCKET_NAME=${aws_s3_bucket.files.bucket}");
    expect(uow.handoff.files("p1")["code/box/user-data.sh"]).toContain("FILES_BUCKET_NAME");
  });
});
