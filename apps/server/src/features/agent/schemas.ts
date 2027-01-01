import { AGENT_CLIENT_HEADER, AGENT_SESSION_HEADER, type AgentSetupResponse, type AgentStatusResponse, AGENT_EXAMPLE_PROMPT } from "@bifrost/shared";
import type { AgentSetup, AgentStatus } from "./domain.js";
import type { AgentCaller } from "./service.js";

const SESSION = /^[A-Za-z0-9-]{8,64}$/;
const CLIENT_MAX = 80;

export function callerOf(header: (name: string) => string | undefined): AgentCaller | null {
  const session = header(AGENT_SESSION_HEADER)?.trim();
  if (!session || !SESSION.test(session)) return null;
  const client = header(AGENT_CLIENT_HEADER)?.replace(/[^\x20-\x7e]/g, "").trim().slice(0, CLIENT_MAX);
  return { session, client: client || null };
}

export const isSessionId = (id: string): boolean => SESSION.test(id);

export const toSetupOut = (setup: AgentSetup): AgentSetupResponse => ({
  serverName: setup.serverName,
  command: setup.command,
  args: setup.args,
  env: setup.env,
  entryPath: setup.entryPath,
  entryFound: setup.entryFound,
  autoStart: setup.autoStart,
  claudeCode: { command: setup.claudeCodeCommand },
  claudeDesktop: { config: setup.desktopConfig, configPath: setup.desktopConfigPath },
  examplePrompt: AGENT_EXAMPLE_PROMPT,
});

export const toStatusOut = (status: AgentStatus): AgentStatusResponse => ({
  now: status.now.toISOString(),
  activeWindowMs: status.activeWindowMs,
  sessions: status.sessions.map((s) => ({ id: s.id, client: s.client, connectedAt: s.connectedAt.toISOString(), lastSeenAt: s.lastSeenAt.toISOString(), active: s.active })),
  lastAction: status.lastAction && {
    summary: status.lastAction.summary,
    projectId: status.lastAction.projectId,
    projectName: status.lastAction.projectName,
    at: status.lastAction.at.toISOString(),
  },
});
