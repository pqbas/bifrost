export const AGENT_API = {
  setup: "/api/agent/setup",
  status: "/api/agent/status",
  events: "/api/agent/events",
  heartbeat: "/api/agent/heartbeat",
  session: (id: string) => `/api/agent/sessions/${id}`,
} as const;

export const AGENT_SESSION_HEADER = "x-bifrost-agent-session";
export const AGENT_CLIENT_HEADER = "x-bifrost-agent-client";

export const AGENT_SERVER_NAME = "bifrost";
export const AGENT_HEARTBEAT_MS = 15_000;
export const AGENT_ACTIVE_MS = 45_000;

export const AGENT_STATUS_EVENT = "status";
export const AGENT_PING_EVENT = "ping";

export const AGENT_EXAMPLE_PROMPT = "Diseña en Bifrost una API con API Gateway, Lambda y DynamoDB para guardar pedidos, y deja el diagrama listo para desplegar.";

export interface AgentLaunch {
  command: string;
  args: string[];
  /** BIFROST_URL and BIFROST_WEB_URL from a source checkout; empty for the packaged app, whose `bifrost mcp` finds the server itself. */
  env: Record<string, string>;
}

export interface AgentSetupResponse extends AgentLaunch {
  serverName: string;
  /** The file the command runs: the MCP entry of a checkout, or the installed `bifrost` binary. */
  entryPath: string;
  entryFound: boolean;
  /** `bifrost mcp` starts the server when it isn't running (packaged app), so Bifrost needn't stay open. */
  autoStart: boolean;
  claudeCode: { command: string };
  claudeDesktop: { config: string; configPath: string | null };
  examplePrompt: string;
}

export interface AgentActionResponse {
  summary: string;
  projectId: string | null;
  projectName: string | null;
  at: string;
}

export interface AgentSessionResponse {
  id: string;
  client: string | null;
  connectedAt: string;
  lastSeenAt: string;
  active: boolean;
}

export interface AgentStatusResponse {
  now: string;
  activeWindowMs: number;
  sessions: AgentSessionResponse[];
  lastAction: AgentActionResponse | null;
}
