import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import type { McpConfig } from "./config.js";
import { keepPresence } from "./presence.js";
import { createBifrostAgent } from "./server.js";

/** Serves the MCP on stdio until the client closes it. Used by `bun src/main.ts` and by `bifrost mcp`. */
export async function runMcp(config: McpConfig): Promise<void> {
  const { server, client } = createBifrostAgent(config);
  server.server.oninitialized = () => void client.heartbeat();
  await server.connect(new StdioServerTransport());
  const leave = keepPresence(client);
  const shutdown = (): void => void leave().finally(() => process.exit(0));
  process.stdin.on("end", shutdown);
  process.stdin.on("close", shutdown);
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  console.error(`bifrost mcp on stdio, talking to ${config.bifrostUrl}`);
}
