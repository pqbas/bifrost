import { AGENT_API, type AgentSetupResponse, type ErrorResponse } from "@bifrost/shared";
import { apiFetch } from "../http";

export async function getAgentSetup(): Promise<AgentSetupResponse> {
  const res = await apiFetch(AGENT_API.setup);
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ErrorResponse | null;
    throw new Error(body?.error ?? `HTTP ${res.status}`);
  }
  return (await res.json()) as AgentSetupResponse;
}

export const agentEventsUrl = (): string => AGENT_API.events;
