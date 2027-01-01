import type { Hono } from "hono";
import { API } from "@bifrost/shared";
import type { TemplateCatalog } from "./domain.js";
import { toTemplateListOut } from "./schemas.js";
import { listTemplates } from "./service.js";

export function templateRoutes(app: Hono, catalog: TemplateCatalog): void {
  app.get(API.templates, async (c) => c.json(toTemplateListOut(await listTemplates(catalog))));
}
