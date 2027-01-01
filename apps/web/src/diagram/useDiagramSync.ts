import { useEffect, useRef, useState } from "react";
import { DIAGRAM_EVENT, DIAGRAM_PING_EVENT, parseDiagram, type Diagram } from "@bifrost/shared";
import { diagramEventsUrl, fetchDiagram, saveDiagram } from "./api";
import { DiagramSync, type SaveStatus } from "./sync";
import { keptChangesOf } from "./kept-change";
import { logDisconnected, openEventStream, type EventStream } from "../http";
import { clearNotice, noticeId, showNotice } from "../notices/store";

export type { SaveStatus } from "./sync";

const RECONNECT_MS = 2000;
const SILENCE_MS = 20000;
const STREAM = "diagram";
const LEAVING_WAIT_MS = 5000;
const WRITER = `web-${crypto.randomUUID().slice(0, 8)}`;

const savesAfterLeaving = new Map<string, Promise<unknown>>();

function trackSaveAfterLeaving(projectId: string, saving: Promise<void>): void {
  const all: Promise<unknown> = Promise.all([savesAfterLeaving.get(projectId), saving]).finally(() => {
    if (savesAfterLeaving.get(projectId) === all) savesAfterLeaving.delete(projectId);
  });
  savesAfterLeaving.set(projectId, all);
}

async function saveAfterLeavingEnds(projectId: string): Promise<void> {
  const saving = savesAfterLeaving.get(projectId);
  if (saving) await Promise.race([saving, new Promise((resolve) => setTimeout(resolve, LEAVING_WAIT_MS))]);
}

function readDiagramEvent(raw: string): { diagram: Diagram; writer: unknown } | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null || !("diagram" in data)) return null;
  const parsed = parseDiagram(data.diagram);
  if (!parsed.ok) return null;
  return { diagram: parsed.diagram, writer: "writer" in data ? data.writer : undefined };
}

interface Callbacks {
  onRemote: (diagram: Diagram, initial: boolean) => void;
  onLoadError: (message: string) => void;
  onSaved?: () => void;
}

export function useDiagramSync(projectId: string, local: Diagram | null, callbacks: Callbacks): { status: SaveStatus } {
  const [status, setStatus] = useState<SaveStatus>("idle");
  const latest = useRef(callbacks);
  latest.current = callbacks;
  const engine = useRef<DiagramSync | null>(null);

  useEffect(() => {
    const lastChange = noticeId("last-change", projectId);
    const sync = new DiagramSync(
      { load: () => fetchDiagram(projectId), save: (d, base) => saveDiagram(projectId, d, base, WRITER) },
      {
        onRemote: (d, initial) => latest.current.onRemote(d, initial),
        onLoadError: (m) => latest.current.onLoadError(m),
        onStatus: setStatus,
        onSaved: () => latest.current.onSaved?.(),
        onKept: (pending) => {
          if (pending) showNotice({ id: lastChange, projectId, message: "Your last change wasn't saved.", retry: () => sync.retry() });
          else clearNotice(lastChange);
        },
      },
      undefined,
      { kept: keptChangesOf(projectId) },
    );
    engine.current = sync;
    setStatus("idle");
    let events: EventStream | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let closed = false;
    void saveAfterLeavingEnds(projectId).then(() => {
      if (!closed) void sync.start();
    });
    let watchdog: ReturnType<typeof setTimeout> | null = null;
    const reconnect = (): void => {
      events?.close();
      if (watchdog) clearTimeout(watchdog);
      if (!closed) retry = setTimeout(listen, RECONNECT_MS);
    };
    const alive = (): void => {
      if (watchdog) clearTimeout(watchdog);
      watchdog = setTimeout(() => {
        logDisconnected(STREAM);
        reconnect();
      }, SILENCE_MS);
    };
    const listen = (): void => {
      alive();
      events = openEventStream(diagramEventsUrl(projectId), {
        name: STREAM,
        reconnectMs: RECONNECT_MS,
        on: {
          [DIAGRAM_PING_EVENT]: alive,
          [DIAGRAM_EVENT]: (raw) => {
            alive();
            const event = readDiagramEvent(raw);
            if (!event || event.writer === WRITER) return;
            sync.receive(event.diagram);
          },
        },
      });
    };
    listen();
    return () => {
      closed = true;
      if (retry) clearTimeout(retry);
      if (watchdog) clearTimeout(watchdog);
      events?.close();
      trackSaveAfterLeaving(projectId, sync.dispose());
      engine.current = null;
    };
  }, [projectId]);

  const serialized = local ? JSON.stringify(local) : null;
  useEffect(() => {
    if (serialized !== null) engine.current?.setLocal(JSON.parse(serialized) as Diagram);
  }, [serialized]);

  return { status };
}
