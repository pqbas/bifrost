import type { Hono } from "hono";
import { API, DIAGRAM_BASE_REVISION_HEADER, DIAGRAM_EVENT, DIAGRAM_PING_EVENT, DIAGRAM_WRITER_HEADER } from "@bifrost/shared";
import { idParam, readJsonBody } from "#server/http-input.js";
import { formatLiveMessage, streamLive } from "#server/http-live.js";
import type { UnitOfWork } from "#server/shared/uow.js";
import type { ServiceKeyStore } from "#server/features/service-keys/domain/model.js";
import { NO_FEED, type DiagramFeed } from "../domain/model.js";
import { parseChangesBody, parseDiagramBody, toChangesOut, toSaveOut, writerHeader } from "./schemas.js";
import { changeDiagram, getDiagram, saveDiagram } from "../services/diagram.js";
import { LiveDiagram } from "../services/live-diagram.js";

export const DIAGRAM_HEARTBEAT_MS = 8000;

export function diagramRoutes(app: Hono, uow: UnitOfWork, feed: DiagramFeed = NO_FEED, keys?: ServiceKeyStore): void {
  app.get(API.diagram(":id"), async (c) => c.json(await getDiagram(uow, idParam(c))));
  app.put(API.diagram(":id"), async (c) => {
    const diagram = parseDiagramBody(await readJsonBody(c));
    const options = { baseRevision: c.req.header(DIAGRAM_BASE_REVISION_HEADER) ?? null, writer: writerHeader(c.req.header(DIAGRAM_WRITER_HEADER)), feed, keys };
    return c.json(toSaveOut(await saveDiagram(uow, idParam(c), diagram, undefined, options)));
  });
  app.post(API.diagramChanges(":id"), async (c) => {
    const changes = parseChangesBody(await readJsonBody(c));
    return c.json(toChangesOut(await changeDiagram(uow, idParam(c), changes, { writer: writerHeader(c.req.header(DIAGRAM_WRITER_HEADER)), feed, keys })));
  });
  app.get(API.diagramEvents(":id"), async (c) => {
    const projectId = idParam(c);
    // A missing project answers 404 as JSON here, which is no longer possible once the stream starts.
    const live = await LiveDiagram.connect(uow, feed, projectId);
    return streamLive(c, {
      heartbeatMs: DIAGRAM_HEARTBEAT_MS,
      ping: formatLiveMessage({ event: DIAGRAM_PING_EVENT, data: "" }),
      open: (wake) => {
        live.onSave(wake);
        return {
          next: async () => {
            const event = live.next();
            return event ? [{ event: DIAGRAM_EVENT, data: JSON.stringify(event) }] : [];
          },
          close: live.close,
        };
      },
    });
  });
}
