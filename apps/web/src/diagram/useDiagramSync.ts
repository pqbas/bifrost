import { useEffect, useRef, useState } from "react";
import { DIAGRAM_EVENT, DIAGRAM_PING_EVENT, parseDiagram, type Diagram, type DiagramEventData } from "@bifrost/shared";
import { diagramEventsUrl, fetchDiagram, saveDiagram } from "./api";
import { DiagramSync, type SaveStatus } from "./sync";
import { openEventStream, type EventStream } from "../http";

export type { SaveStatus } from "./sync";

const RECONNECT_MS = 2000;
const SILENCE_MS = 20000;
const WRITER = `web-${crypto.randomUUID().slice(0, 8)}`;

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
    const sync = new DiagramSync(
      { load: () => fetchDiagram(projectId), save: (d, base) => saveDiagram(projectId, d, base, WRITER) },
      {
        onRemote: (d, initial) => latest.current.onRemote(d, initial),
        onLoadError: (m) => latest.current.onLoadError(m),
        onStatus: setStatus,
        onSaved: () => latest.current.onSaved?.(),
      },
    );
    engine.current = sync;
    setStatus("idle");
    void sync.start();
    let events: EventStream | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let closed = false;
    let watchdog: ReturnType<typeof setTimeout> | null = null;
    const reconnect = (): void => {
      events?.close();
      if (watchdog) clearTimeout(watchdog);
      if (!closed) retry = setTimeout(listen, RECONNECT_MS);
    };
    const alive = (): void => {
      if (watchdog) clearTimeout(watchdog);
      watchdog = setTimeout(reconnect, SILENCE_MS);
    };
    const listen = (): void => {
      alive();
      events = openEventStream(diagramEventsUrl(projectId), {
        reconnectMs: RECONNECT_MS,
        on: {
          [DIAGRAM_PING_EVENT]: alive,
          [DIAGRAM_EVENT]: (raw) => {
            alive();
            const data = JSON.parse(raw) as DiagramEventData;
            if (data.writer === WRITER) return;
            const parsed = parseDiagram(data.diagram);
            if (parsed.ok) sync.receive(parsed.diagram);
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
      sync.dispose();
      engine.current = null;
    };
  }, [projectId]);

  const serialized = local ? JSON.stringify(local) : null;
  useEffect(() => {
    if (serialized !== null) engine.current?.setLocal(JSON.parse(serialized) as Diagram);
  }, [serialized]);

  return { status };
}
