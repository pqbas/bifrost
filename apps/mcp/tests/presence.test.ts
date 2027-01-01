import { expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { AgentPresence } from "../../server/src/features/agent/presence.js";
import { agentInstall, createApp } from "../../server/src/main.js";
import { loadConfig } from "../../server/src/config.js";
import { FakeUnitOfWork } from "../../server/tests/fakes.js";
import { keepPresence } from "../src/presence.js";
import { createBifrostAgent } from "../src/server.js";

test("the MCP identifies its session and AI client, so Bifrost shows it connected with its last action", async () => {
  const presence = new AgentPresence();
  const app = createApp(new FakeUnitOfWork(), { log: false, projectsRoot: "/projects", agent: { presence, install: agentInstall(loadConfig({})) } });
  const { server, client: bifrost } = createBifrostAgent({ bifrostUrl: "http://bifrost.test/", webUrl: "http://web.test/" }, (input, init) => Promise.resolve(app.request(input, init)), "test-session-1234");
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const ai = new Client({ name: "claude-code", version: "9.9.9" });
  await ai.connect(clientSide);

  const leave = keepPresence(bifrost, 60_000);
  await Bun.sleep(5);
  expect(presence.status().sessions[0]).toMatchObject({ id: "test-session-1234", active: true });

  await ai.callTool({ name: "create_project", arguments: { name: "Orders project" } });
  await ai.callTool({ name: "add_block", arguments: { project: "Orders project", kind: "lambda", name: "Orders" } });
  const status = presence.status();
  expect(status.sessions[0]?.client).toBe("claude-code 9.9.9");
  expect(status.lastAction).toMatchObject({ projectName: "Orders project" });
  expect(status.lastAction?.summary).toContain('"Orders"');

  await leave();
  expect(presence.status().sessions).toEqual([]);
  await ai.close();
});
