import type { Hono } from "hono";
import { API, type OpenFolderResponse } from "@bifrost/shared";
import { idParam } from "../../../http-input.js";
import { InvalidInput } from "../../../shared/errors.js";
import type { UnitOfWork } from "../../../shared/uow.js";
import type { FolderOpener, HandoffFiles } from "../domain/ports.js";
import { getHandoff, handoffZip, openBlockFolder } from "../services/handoff.js";

export interface HandoffAdapters {
  files: HandoffFiles;
  opener: FolderOpener;
}

export function handoffRoutes(app: Hono, uow: UnitOfWork, adapters: HandoffAdapters): void {
  app.get(API.handoff(":id"), async (c) => c.json(await getHandoff(uow, idParam(c))));
  app.get(API.handoffZip(":id"), async (c) => {
    const zip = await handoffZip(uow, adapters.files, idParam(c));
    return c.body(zip.bytes as Uint8Array<ArrayBuffer>, 200, {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${zip.filename}"`,
    });
  });
  app.post(API.handoffOpen(":id", ":nodeId"), async (c) => {
    const nodeId = c.req.param("nodeId");
    if (!nodeId) throw new InvalidInput("block id is missing");
    return c.json<OpenFolderResponse>({ opened: await openBlockFolder(uow, adapters.opener, idParam(c), nodeId) });
  });
}
