import type { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { API, DIAGRAM_BASE_REVISION_HEADER, DIAGRAM_EVENT, DIAGRAM_PING_EVENT, DIAGRAM_WRITER_HEADER, type DiagramEventData } from "@bifrost/shared";
import { idParam, readJsonBody } from "#server/http-input.js";
import type { UnitOfWork } from "#server/shared/uow.js";
import type { ServiceKeyStore } from "#server/features/service-keys/domain/model.js";
import { NO_FEED, type DiagramFeed, type SavedDiagram } from "../domain/model.js";
import { parseChangesBody, parseDiagramBody, toChangesOut, toSaveOut, writerHeader } from "./schemas.js";
import { changeDiagram, getDiagram, saveDiagram } from "../services/diagram.js";

export const DIAGRAM_HEARTBEAT_MS = 8000;

const eventOf = (event: Pick<SavedDiagram, "diagram" | "writer">): string => JSON.stringify({ diagram: event.diagram, writer: event.writer } satisfies DiagramEventData);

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
    const current = await getDiagram(uow, projectId);
    return streamSSE(c, async (stream) => {
      const queue: SavedDiagram[] = [];
      let wake: (() => void) | null = null;
      const unsubscribe = feed.subscribe(projectId, (event) => {
        queue.push(event);
        wake?.();
      });
      let open = true;
      stream.onAbort(() => {
        open = false;
        wake?.();
      });
      try {
        await stream.writeSSE({ event: DIAGRAM_EVENT, data: eventOf({ diagram: current, writer: null }) });
        while (open) {
          const event = queue.shift();
          if (event) {
            await stream.writeSSE({ event: DIAGRAM_EVENT, data: eventOf(event) });
            continue;
          }
          await new Promise<void>((resolve) => {
            const t = setTimeout(resolve, DIAGRAM_HEARTBEAT_MS);
            wake = () => (clearTimeout(t), resolve());
          });
          wake = null;
          if (open && !queue.length) await stream.writeSSE({ event: DIAGRAM_PING_EVENT, data: "" });
        }
      } finally {
        unsubscribe();
      }
    });
  });
}
