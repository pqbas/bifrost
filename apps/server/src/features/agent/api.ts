import type { Context, Hono, MiddlewareHandler } from "hono";
import { streamSSE } from "hono/streaming";
import { AGENT_API, AGENT_PING_EVENT, AGENT_STATUS_EVENT } from "@bifrost/shared";
import { InvalidInput } from "#server/shared/errors.js";
import type { UnitOfWork } from "#server/shared/uow.js";
import type { AgentInstall } from "./domain.js";
import type { AgentPresence } from "./presence.js";
import { callerOf, isSessionId, toSetupOut, toStatusOut } from "./schemas.js";
import { agentSetup, recordAgentRequest } from "./service.js";

export const AGENT_EVENTS_PING_MS = 10_000;

const needsBody = (method: string): boolean => method !== "GET" && method !== "HEAD";

export function agentObserver(presence: AgentPresence, uow: UnitOfWork): MiddlewareHandler {
  return async (c, next) => {
    const caller = callerOf((name) => c.req.header(name));
    await next();
    if (!caller || c.req.path === AGENT_API.session(caller.session)) return;
    const body = needsBody(c.req.method) ? await c.res.clone().json().catch(() => null) : null;
    try {
      await recordAgentRequest(presence, uow, caller, { method: c.req.method, path: c.req.path, status: c.res.status, body });
    } catch (err) {
      console.error("agent activity was not recorded:", err instanceof Error ? err.message : err);
    }
  };
}

function statusStream(c: Context, presence: AgentPresence): Response {
  return streamSSE(c, async (stream) => {
    let dirty = true;
    let wake: (() => void) | null = null;
    const unsubscribe = presence.subscribe(() => {
      dirty = true;
      wake?.();
    });
    let open = true;
    stream.onAbort(() => {
      open = false;
      wake?.();
    });
    try {
      while (open) {
        if (dirty) {
          dirty = false;
          await stream.writeSSE({ event: AGENT_STATUS_EVENT, data: JSON.stringify(toStatusOut(presence.status())) });
          continue;
        }
        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, AGENT_EVENTS_PING_MS);
          wake = () => (clearTimeout(t), resolve());
        });
        wake = null;
        if (open && !dirty) await stream.writeSSE({ event: AGENT_PING_EVENT, data: "" });
      }
    } finally {
      unsubscribe();
    }
  });
}

export function agentRoutes(app: Hono, presence: AgentPresence, install: AgentInstall): void {
  app.get(AGENT_API.setup, (c) => c.json(toSetupOut(agentSetup(install, c.req.header("x-forwarded-host")?.split(",")[0]?.trim() || c.req.header("host")))));
  app.get(AGENT_API.status, (c) => c.json(toStatusOut(presence.status())));
  app.get(AGENT_API.events, (c) => statusStream(c, presence));
  app.post(AGENT_API.heartbeat, (c) => {
    if (!callerOf((name) => c.req.header(name))) throw new InvalidInput("agent session header is missing");
    return c.body(null, 204);
  });
  app.delete(AGENT_API.session(":sessionId"), (c) => {
    const id = c.req.param("sessionId") ?? "";
    if (!isSessionId(id)) throw new InvalidInput("invalid agent session id");
    presence.leave(id);
    return c.body(null, 204);
  });
}
