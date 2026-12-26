import { describe, expect, test } from "bun:test";
import { AGENT_API, AGENT_CLIENT_HEADER, AGENT_SESSION_HEADER, type AgentSetupResponse, type AgentStatusResponse, type ProjectResponse } from "@bifrost/shared";
import type { AgentInstall } from "../../../src/features/agent/domain.js";
import { AgentPresence } from "../../../src/features/agent/presence.js";
import { createApp } from "../../../src/main.js";
import { FakeUnitOfWork } from "../../fakes.js";

const install: AgentInstall = {
  bunBin: "/opt/bun/bin/bun",
  mcpEntry: "/opt/bifrost/apps/mcp/src/main.ts",
  entryFound: true,
  apiUrl: "http://127.0.0.1:4100",
  webUrl: null,
  platform: "darwin",
  home: "/Users/ana",
  appData: null,
};

const SESSION = "0b6f7c1e-1111-4222-8333-944455556666";
const agentHeaders = { [AGENT_SESSION_HEADER]: SESSION, [AGENT_CLIENT_HEADER]: "claude-code 2.1.0", "content-type": "application/json" };

function setup() {
  const presence = new AgentPresence();
  const app = createApp(new FakeUnitOfWork(), { log: false, projectsRoot: "/projects", agent: { presence, install } });
  const status = async (): Promise<AgentStatusResponse> => (await (await app.request(AGENT_API.status)).json()) as AgentStatusResponse;
  return { app, presence, status };
}

describe("agent API", () => {
  test("setup returns copy-ready snippets with absolute paths and the URL the browser is using", async () => {
    const { app } = setup();
    const res = await app.request(AGENT_API.setup, { headers: { host: "127.0.0.1:5199" } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as AgentSetupResponse;
    expect(body.command).toBe("/opt/bun/bin/bun");
    expect(body.args).toEqual(["/opt/bifrost/apps/mcp/src/main.ts"]);
    expect(body.env).toEqual({ BIFROST_URL: "http://127.0.0.1:4100", BIFROST_WEB_URL: "http://127.0.0.1:5199" });
    expect(body.claudeCode.command).toStartWith("claude mcp add bifrost --scope user ");
    expect(body.claudeCode.command).toEndWith("-- /opt/bun/bin/bun /opt/bifrost/apps/mcp/src/main.ts");
    expect(JSON.parse(body.claudeDesktop.config).mcpServers.bifrost.command).toBe("/opt/bun/bin/bun");
    expect(body.claudeDesktop.configPath).toContain("claude_desktop_config.json");
    expect(body.examplePrompt.length).toBeGreaterThan(10);
  });

  test("no agent is connected until the MCP sends a heartbeat", async () => {
    const { app, status } = setup();
    expect((await status()).sessions).toEqual([]);
    expect((await app.request(AGENT_API.heartbeat, { method: "POST" })).status).toBe(400);
    expect((await app.request(AGENT_API.heartbeat, { method: "POST", headers: agentHeaders })).status).toBe(204);
    const after = await status();
    expect(after.sessions).toHaveLength(1);
    expect(after.sessions[0]).toMatchObject({ id: SESSION, client: "claude-code 2.1.0", active: true });
    expect(after.lastAction).toBeNull();
  });

  test("records the agent's last action with the project name, and ignores browser requests", async () => {
    const { app, status } = setup();
    const created = (await (await app.request("/api/projects", { method: "POST", headers: agentHeaders, body: JSON.stringify({ name: "Tienda" }) })).json()) as ProjectResponse;
    expect((await status()).lastAction).toMatchObject({ summary: "Created the project", projectId: created.id, projectName: "Tienda" });

    const changes = { changes: [{ op: "addBlock", kind: "lambda", name: "Orders" }] };
    const res = await app.request(`/api/projects/${created.id}/diagram/changes`, { method: "POST", headers: agentHeaders, body: JSON.stringify(changes) });
    expect(res.status).toBe(200);
    const action = (await status()).lastAction;
    expect(action?.projectName).toBe("Tienda");
    expect(action?.summary).toContain('"Orders"');
    expect(action?.summary).not.toContain("(");

    await app.request(`/api/projects/${created.id}/diagram`);
    expect((await status()).lastAction?.summary).toContain('"Orders"');
  });

  test("a session leaves when the MCP says goodbye", async () => {
    const { app, status } = setup();
    await app.request(AGENT_API.heartbeat, { method: "POST", headers: agentHeaders });
    const res = await app.request(AGENT_API.session(SESSION), { method: "DELETE", headers: agentHeaders });
    expect(res.status).toBe(204);
    expect((await status()).sessions).toEqual([]);
    expect((await app.request(AGENT_API.session("x"), { method: "DELETE" })).status).toBe(400);
  });

  test("streams the status over SSE and again on every change", async () => {
    const { app } = setup();
    const res = await app.request(AGENT_API.events);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let text = "";
    const until = async (needle: string): Promise<void> => {
      while (!text.includes(needle)) text += decoder.decode((await reader.read()).value);
    };
    await until("event: status");
    await app.request(AGENT_API.heartbeat, { method: "POST", headers: agentHeaders });
    await until(SESSION);
    await reader.cancel();
  });
});
