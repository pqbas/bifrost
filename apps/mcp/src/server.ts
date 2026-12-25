import { randomUUID } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/server";
import { BifrostClient, type Fetch } from "./bifrost-client.js";
import type { McpConfig } from "./config.js";
import { SERVER_INSTRUCTIONS, registerTools } from "./tools.js";

export interface BifrostAgent {
  server: McpServer;
  client: BifrostClient;
}

function clientLabel(server: McpServer): string | null {
  const info = server.server.getClientVersion();
  return info ? `${info.name} ${info.version}`.trim() : null;
}

export function createBifrostAgent(config: McpConfig, fetchImpl?: Fetch, session: string = randomUUID()): BifrostAgent {
  const server = new McpServer({ name: "bifrost", version: "0.1.0" }, { instructions: SERVER_INSTRUCTIONS });
  const client = new BifrostClient(config.bifrostUrl, fetchImpl, { session, client: () => clientLabel(server) }, config.token);
  registerTools(server, { client, webUrl: config.webUrl });
  return { server, client };
}

export const createBifrostMcp = (config: McpConfig, fetchImpl?: Fetch): McpServer => createBifrostAgent(config, fetchImpl).server;
