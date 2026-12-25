import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { BLOCK_KINDS } from "@bifrost/shared";
import { createApp } from "../../server/src/main.js";
import { FakeUnitOfWork } from "../../server/tests/fakes.js";
import type { Fetch } from "../src/bifrost-client.js";
import { createBifrostMcp } from "../src/server.js";

const config = { bifrostUrl: "http://bifrost.test/", webUrl: "http://web.test/" };

async function connect(fetchImpl: Fetch): Promise<Client> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createBifrostMcp(config, fetchImpl).connect(serverSide);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientSide);
  return client;
}

type Result = { text: string; isError: boolean };

async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<Result> {
  const result = await client.callTool({ name, arguments: args });
  const content = result.content as { type: string; text?: string }[];
  return { text: content.map((c) => c.text ?? "").join("\n"), isError: result.isError === true };
}

let client: Client;
let uow: FakeUnitOfWork;

beforeEach(async () => {
  uow = new FakeUnitOfWork();
  const app = createApp(uow, { log: false, projectsRoot: "/projects" });
  client = await connect((input, init) => Promise.resolve(app.request(input, init)));
});

afterEach(async () => {
  await client.close();
});

describe("bifrost MCP tools", () => {
  test("exposes design and read tools only, never deploy, destroy or GitHub writes", async () => {
    const names = (await client.listTools()).tools.map((t) => t.name).sort();
    expect(names).toEqual([
      "add_block",
      "apply_changes",
      "connect_blocks",
      "create_project",
      "disconnect_blocks",
      "get_catalog",
      "get_deploy_status",
      "get_diagram",
      "get_run_logs",
      "get_terraform",
      "layout_diagram",
      "list_projects",
      "list_templates",
      "remove_block",
      "request_deploy",
      "update_block",
    ]);
    for (const name of names) expect(name).not.toMatch(/apply_run|approve|destroy|publish|push|invite|start/);
  });

  test("the catalog names every block kind, its targets and its properties", async () => {
    const { text } = await call(client, "get_catalog");
    for (const kind of BLOCK_KINDS) expect(text).toContain(`- ${kind}:`);
    expect(text).toContain("apiGateway -> alb, lambda");
    expect(text).toContain("memoryMb (integer, 128..10240, por defecto 512)");
    const connect = (await client.listTools()).tools.find((t) => t.name === "connect_blocks");
    expect(connect?.description).toContain("sqs -> lambda");
  });

  test("designs a project end to end and refuses a wire the canvas would refuse", async () => {
    const created = await call(client, "create_project", { name: "Pedidos" });
    expect(created.text).toContain('Proyecto "Pedidos" creado');
    expect(created.text).toContain("http://web.test/projects/");

    const drawn = await call(client, "apply_changes", {
      project: "Pedidos",
      changes: [
        { op: "addBlock", kind: "apiGateway", name: "API pública" },
        { op: "addBlock", kind: "lambda", name: "Crear pedido", properties: { memoryMb: 1024 } },
        { op: "addBlock", kind: "sqs", name: "Cola de pedidos" },
        { op: "addBlock", kind: "lambda", name: "Procesar pedido" },
        { op: "addBlock", kind: "dynamodb", name: "Pedidos" },
        { op: "connect", from: "API pública", to: "Crear pedido" },
        { op: "connect", from: "Crear pedido", to: "Cola de pedidos", label: "encola" },
        { op: "connect", from: "Cola de pedidos", to: "Procesar pedido" },
        { op: "connect", from: "Procesar pedido", to: "Pedidos", label: "escribe" },
      ],
    });
    expect(drawn.isError).toBe(false);
    expect(drawn.text).toContain("5 bloques, 4 conexiones");
    expect(drawn.text).toContain("Terraform sin advertencias.");

    const refused = await call(client, "connect_blocks", { project: "Pedidos", from: "Pedidos", to: "Cola de pedidos" });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("DynamoDB no llama a otros servicios");

    const badProperty = await call(client, "update_block", { project: "Pedidos", block: "Cola de pedidos", properties: { batchSize: 0 } });
    expect(badProperty.isError).toBe(true);
    expect(badProperty.text).toContain("batchSize: Debe estar entre 1 y 10000.");

    const hostileName = await call(client, "update_block", { project: "Pedidos", block: "Cola de pedidos", name: "x */\nimport('child_process')" });
    expect(hostileName.isError).toBe(true);
    expect(hostileName.text).toContain("saltos de línea");

    const props = await call(client, "update_block", { project: "Pedidos", block: "Cola de pedidos", properties: { maxReceiveCount: 3 } });
    expect(props.text).toContain('propiedades={"maxReceiveCount":3}');

    const terraform = await call(client, "get_terraform", { project: "Pedidos", file: "main.tf" });
    expect(terraform.text).toContain("--- main.tf ---");
    expect(terraform.text).toContain("aws_sqs_queue");

    const deploy = await call(client, "request_deploy", { project: "Pedidos" });
    expect(deploy.text).toContain("presione Deploy");
  });

  test("unknown projects and blocks get a clear message", async () => {
    expect((await call(client, "get_diagram", { project: "Nada" })).text).toContain("Todavía no hay proyectos");
    await call(client, "create_project", { name: "Uno" });
    const missing = await call(client, "remove_block", { project: "Uno", block: "Fantasma" });
    expect(missing.isError).toBe(true);
    expect(missing.text).toContain('No existe el bloque "Fantasma"');
  });
});

describe("when Bifrost is not running", () => {
  test("every tool says to run bun run dev", async () => {
    const offline = await connect(() => Promise.reject(new TypeError("fetch failed")));
    const result = await call(offline, "list_projects");
    expect(result.isError).toBe(true);
    expect(result.text).toContain("bun run dev");
    await offline.close();
  });
});
