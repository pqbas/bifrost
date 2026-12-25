import { describe, expect, test } from "bun:test";
import { buildSetup, claudeCodeCommand, describeAgentRequest, desktopConfigPath, shellQuote, webUrlFromHost, type AgentInstall } from "../../../src/features/agent/domain.js";
import { AgentPresence } from "../../../src/features/agent/presence.js";

const install: AgentInstall = {
  bunBin: "/Users/ana/.bun/bin/bun",
  mcpEntry: "/Users/ana/code/bifrost/apps/mcp/src/main.ts",
  entryFound: true,
  apiUrl: "http://127.0.0.1:4000",
  webUrl: null,
  platform: "darwin",
  home: "/Users/ana",
  appData: null,
};

describe("agent setup", () => {
  test("builds a user-scope claude mcp add command with absolute paths and the running URLs", () => {
    const setup = buildSetup(install, "127.0.0.1:5174");
    expect(setup.env).toEqual({ BIFROST_URL: "http://127.0.0.1:4000", BIFROST_WEB_URL: "http://127.0.0.1:5174" });
    expect(setup.claudeCodeCommand).toBe(
      "claude mcp add bifrost --scope user -e BIFROST_URL=http://127.0.0.1:4000 -e BIFROST_WEB_URL=http://127.0.0.1:5174 -- /Users/ana/.bun/bin/bun /Users/ana/code/bifrost/apps/mcp/src/main.ts",
    );
    expect(JSON.parse(setup.desktopConfig)).toEqual({
      mcpServers: { bifrost: { command: install.bunBin, args: [install.mcpEntry], env: setup.env } },
    });
    expect(setup.desktopConfigPath).toBe("/Users/ana/Library/Application Support/Claude/claude_desktop_config.json");
  });

  test("points the MCP of a source checkout at the running server's token file", () => {
    const setup = buildSetup({ ...install, tokenFile: "/Users/ana/Library/Application Support/com.bifrost.desktop/tokens/api-4000.token" }, "127.0.0.1:5174");
    expect(setup.env.BIFROST_TOKEN_FILE).toBe("/Users/ana/Library/Application Support/com.bifrost.desktop/tokens/api-4000.token");
    expect(setup.claudeCodeCommand).toContain("-e 'BIFROST_TOKEN_FILE=/Users/ana/Library/Application Support/com.bifrost.desktop/tokens/api-4000.token'");
    expect(buildSetup({ ...install, mcpBin: "/x/bifrost", tokenFile: "/t" }, undefined).env).toEqual({});
  });

  test("quotes paths with spaces so the command can be pasted as is", () => {
    expect(shellQuote("/Users/Ana María/bun", "darwin")).toBe("'/Users/Ana María/bun'");
    expect(shellQuote("it's", "darwin")).toBe("'it'\\''s'");
    expect(claudeCodeCommand({ command: "C:\\Program Files\\bun.exe", args: ["C:\\b\\main.ts"], env: { BIFROST_URL: "u", BIFROST_WEB_URL: "w" } }, "win32")).toContain('"C:\\Program Files\\bun.exe"');
  });

  test("the web URL comes from config, else from the proxied host, else the Vite default", () => {
    expect(buildSetup({ ...install, webUrl: "http://127.0.0.1:9000" }, "127.0.0.1:5174").env.BIFROST_WEB_URL).toBe("http://127.0.0.1:9000");
    expect(webUrlFromHost("127.0.0.1:4000", install.apiUrl)).toBeNull();
    expect(webUrlFromHost("evil.example:80", install.apiUrl)).toBeNull();
    expect(buildSetup(install, undefined).env.BIFROST_WEB_URL).toBe("http://127.0.0.1:5173");
  });

  test("Claude Desktop config lives in Application Support on macOS and AppData on Windows", () => {
    expect(desktopConfigPath({ platform: "win32", home: "C:\\Users\\ana", appData: "C:\\Users\\ana\\AppData\\Roaming" })).toBe("C:\\Users\\ana\\AppData\\Roaming\\Claude\\claude_desktop_config.json");
    expect(desktopConfigPath({ platform: "linux", home: "/home/ana", appData: null })).toBeNull();
  });
});

describe("agent request descriptions", () => {
  test("summarizes diagram changes without internal ids", () => {
    const body = { results: [{ summary: 'Agregado Lambda "Orders" (n1).' }, { summary: 'Agregado DynamoDB "Pedidos" (n2).' }, { summary: "Conectado a -> b (e1)." }] };
    expect(describeAgentRequest({ method: "POST", path: "/api/projects/p1/diagram/changes", status: 200, body })).toEqual({
      summary: 'Agregado Lambda "Orders", Agregado DynamoDB "Pedidos" y 1 cambio más',
      projectId: "p1",
      kind: "write",
    });
  });

  test("reports rejected changes and ignores listings", () => {
    expect(describeAgentRequest({ method: "POST", path: "/api/projects/p1/diagram/changes", status: 400, body: { error: "no se puede" } })?.summary).toBe("Intentó un cambio y Bifrost lo rechazó: no se puede");
    expect(describeAgentRequest({ method: "GET", path: "/api/projects", status: 200, body: null })).toBeNull();
    expect(describeAgentRequest({ method: "GET", path: "/api/projects/p1/terraform", status: 200, body: null })?.summary).toBe("Revisó el Terraform generado");
  });
});

describe("agent presence", () => {
  test("a read right after a write keeps the write as the last action", () => {
    let now = new Date("2026-01-01T00:00:00Z");
    const presence = new AgentPresence(() => now);
    presence.act({ kind: "write", summary: "Agregado Lambda", projectId: "p", projectName: "P" });
    presence.act({ kind: "read", summary: "Leyó el diagrama", projectId: "p", projectName: "P" });
    expect(presence.status().lastAction?.summary).toBe("Agregado Lambda");
    now = new Date(now.getTime() + 60_000);
    presence.act({ kind: "read", summary: "Leyó el diagrama", projectId: "p", projectName: "P" });
    expect(presence.status().lastAction?.summary).toBe("Leyó el diagrama");
  });

  test("a session is active until it goes quiet for the active window, and is forgotten later", () => {
    let now = new Date("2026-01-01T00:00:00Z");
    const presence = new AgentPresence(() => now, 45_000);
    presence.seen("session-1", "claude-code 2.1");
    now = new Date(now.getTime() + 30_000);
    expect(presence.status().sessions[0]?.active).toBe(true);
    now = new Date(now.getTime() + 30_000);
    expect(presence.status().sessions[0]).toMatchObject({ client: "claude-code 2.1", active: false });
    now = new Date(now.getTime() + 11 * 60_000);
    expect(presence.status().sessions).toEqual([]);
  });
});

describe("buildSetup for the packaged app", () => {
  test("runs the installed binary through Current, with no env, and says it starts the server", () => {
    const bin = "/Users/ana/Library/Application Support/com.bifrost.desktop/server/Current/bifrost";
    const setup = buildSetup({ ...install, mcpBin: bin }, undefined);
    expect(setup.command).toBe(bin);
    expect(setup.args).toEqual(["mcp"]);
    expect(setup.env).toEqual({});
    expect(setup.autoStart).toBe(true);
    expect(setup.claudeCodeCommand).toBe(`claude mcp add bifrost --scope user -- '${bin}' mcp`);
  });
});
