import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { ApiAccess } from "../../server/src/features/access/domain.js";
import { createApp } from "../../server/src/main.js";
import { FakeUnitOfWork } from "../../server/tests/fakes.js";
import { loadConfig } from "../src/config.js";
import { createBifrostAgent } from "../src/server.js";
import type { Fetch } from "../src/bifrost-client.js";

let dir = "";
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "bifrost-mcp-access-"));
});
afterAll(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

test("the token file is looked up per server port in Bifrost's data folder, unless BIFROST_TOKEN_FILE says where", async () => {
  await writeFile(join(dir, "tokens-file"), "from-file\n");
  expect(loadConfig({ BIFROST_URL: "http://127.0.0.1:4100", BIFROST_TOKEN_FILE: join(dir, "tokens-file") }).token?.()).toBe("from-file");
  expect(loadConfig({ BIFROST_URL: "http://127.0.0.1:4100", BIFROST_TOKEN: "explicit" }).token?.()).toBe("explicit");
  expect(loadConfig({ BIFROST_URL: "http://127.0.0.1:4100", BIFROST_APP_SUPPORT_DIR: dir }).token?.()).toBeNull();
  await Bun.write(join(dir, "tokens", "api-4100.token"), "per-port");
  expect(loadConfig({ BIFROST_URL: "http://127.0.0.1:4100", BIFROST_APP_SUPPORT_DIR: dir }).token?.()).toBe("per-port");
});

test("the MCP sends the current token, picks up a restarted server's new one, and explains a rejection", async () => {
  const port = 47998;
  const file = join(dir, "api.token");
  let access = new ApiAccess({ port }, "first-token-abcdefghij");
  await writeFile(file, access.revealToken());
  const appFor = (a: ApiAccess) => createApp(new FakeUnitOfWork(), { log: false, projectsRoot: "/projects", access: a });
  let app = appFor(access);
  const fetchImpl: Fetch = (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set("host", `127.0.0.1:${port}`);
    return Promise.resolve(app.request(input, { ...init, headers }));
  };
  const config = loadConfig({ BIFROST_URL: `http://127.0.0.1:${port}`, BIFROST_TOKEN_FILE: file });
  const { server, client } = createBifrostAgent(config, fetchImpl, "access-session-1");
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const ai = new Client({ name: "claude-code", version: "1.0.0" });
  await ai.connect(clientSide);

  expect(await client.heartbeat()).toBe(true);
  const created = await ai.callTool({ name: "create_project", arguments: { name: "Pedidos" } });
  expect(created.isError).toBeFalsy();

  access = new ApiAccess({ port }, "second-token-abcdefghij");
  app = appFor(access);
  await writeFile(file, access.revealToken());
  expect((await ai.callTool({ name: "list_projects", arguments: {} })).isError).toBeFalsy();

  await writeFile(file, "stale");
  const rejected = await ai.callTool({ name: "list_projects", arguments: {} });
  expect(rejected.isError).toBe(true);
  expect(JSON.stringify(rejected.content)).toContain("token");
  expect(await client.heartbeat()).toBe(false);
  await ai.close();
});
