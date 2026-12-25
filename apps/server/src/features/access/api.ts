import type { Hono, MiddlewareHandler } from "hono";
import { ACCESS_API, type AccessTicketResponse } from "@bifrost/shared";
import type { ApiAccess } from "./domain.js";

export function accessGuard(access: ApiAccess): MiddlewareHandler {
  return async (c, next) => {
    access.screen({ method: c.req.method, path: c.req.path, header: (name) => c.req.header(name), query: (name) => c.req.query(name) });
    await next();
  };
}

export function accessRoutes(app: Hono, access: ApiAccess): void {
  app.post(ACCESS_API.ticket, (c) => c.json<AccessTicketResponse>({ ticket: access.issueTicket() }));
}
