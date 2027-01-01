import type { Context, Hono } from "hono";
import { API, SERVICE_KEYS_API } from "@bifrost/shared";
import { idParam, readJsonBody } from "#server/http-input.js";
import { Forbidden, InvalidInput } from "#server/shared/errors.js";
import type { UnitOfWork } from "#server/shared/uow.js";
import { callerOf } from "#server/features/agent/schemas.js";
import { parseSaveKeyBody, type ServiceKeyStore } from "../domain/model.js";
import { keyStatus, removeKey, saveKey } from "../services/keys.js";

function nodeParam(c: Context): string {
  const nodeId = c.req.param("nodeId");
  if (!nodeId) throw new InvalidInput("block id is missing");
  return nodeId;
}

function onlyPeople(c: Context): void {
  if (callerOf((name) => c.req.header(name))) throw new Forbidden("Only a person can save or remove API keys, in the Bifrost app. The MCP never handles them.");
}

export function serviceKeyRoutes(app: Hono, uow: UnitOfWork, store: ServiceKeyStore): void {
  app.get(SERVICE_KEYS_API.list(":id"), async (c) => c.json(await keyStatus(uow, store, idParam(c))));
  app.put(SERVICE_KEYS_API.key(":id", ":nodeId"), async (c) => {
    onlyPeople(c);
    const key = parseSaveKeyBody(await readJsonBody(c));
    await saveKey(uow, store, idParam(c), nodeParam(c), key);
    return c.body(null, 204);
  });
  app.delete(SERVICE_KEYS_API.key(":id", ":nodeId"), async (c) => {
    onlyPeople(c);
    await removeKey(uow, store, idParam(c), nodeParam(c));
    return c.body(null, 204);
  });
  app.use(API.project(":id"), async (c, next) => {
    if (c.req.method !== "DELETE") return next();
    const projectId = idParam(c);
    await next();
    if (c.res.ok) await store.forget(projectId).catch((err: unknown) => console.error("keys of a deleted project were not removed:", err instanceof Error ? err.message : err));
  });
}
