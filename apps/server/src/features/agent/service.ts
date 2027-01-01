import { NotFound } from "#server/shared/errors.js";
import type { UnitOfWork } from "#server/shared/uow.js";
import { buildSetup, describeAgentRequest, type AgentInstall, type AgentSetup, type ObservedRequest } from "./domain.js";
import type { AgentPresence } from "./presence.js";

export interface AgentCaller {
  session: string;
  client: string | null;
}

export const agentSetup = (install: AgentInstall, requestHost: string | undefined): AgentSetup => buildSetup(install, requestHost);

async function projectName(uow: UnitOfWork, projectId: string): Promise<string | null> {
  try {
    return await uow.run(async (tx) => (await tx.projects.get(projectId)).name);
  } catch (err) {
    if (err instanceof NotFound) return null;
    throw err;
  }
}

export async function recordAgentRequest(presence: AgentPresence, uow: UnitOfWork, caller: AgentCaller, request: ObservedRequest): Promise<void> {
  presence.seen(caller.session, caller.client);
  const draft = describeAgentRequest(request);
  if (!draft) return;
  presence.act({ ...draft, projectName: draft.projectId ? await projectName(uow, draft.projectId) : null });
}
