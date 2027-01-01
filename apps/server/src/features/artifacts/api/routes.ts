import type { Hono } from "hono";
import { API } from "@bifrost/shared";
import { idParam, readJsonBody } from "#server/http-input.js";
import type { UnitOfWork } from "#server/shared/uow.js";
import type { ServiceKeyStore } from "#server/features/service-keys/domain/model.js";
import { terraformForDiagram, terraformForSavedDiagram } from "../services/terraform-preview.js";
import { parseDiagramBody, toOut } from "./schemas.js";

export function terraformRoutes(app: Hono, uow: UnitOfWork, keys?: ServiceKeyStore): void {
  app.get(API.terraform(":id"), async (c) => c.json(toOut(await terraformForSavedDiagram(uow, idParam(c), keys))));
  app.post(API.terraform(":id"), async (c) => {
    const diagram = parseDiagramBody(await readJsonBody(c));
    return c.json(toOut(await terraformForDiagram(uow, idParam(c), diagram, keys)));
  });
}
