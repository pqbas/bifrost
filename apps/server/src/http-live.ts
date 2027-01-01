import type { Context } from "hono";

export interface LiveMessage {
  event: string;
  /** Must fit on one line, as JSON does. */
  data: string;
}

export interface LiveSource {
  /** What to send now. An empty list means there is nothing until the next wake-up. */
  next(): Promise<LiveMessage[]>;
  close(): void;
}

export interface LiveOptions {
  heartbeatMs: number;
  /** Raw text sent when nothing happened for `heartbeatMs`. */
  ping: string;
  open(wake: () => void): LiveSource;
}

export const formatLiveMessage = ({ event, data }: LiveMessage): string => `event: ${event}\ndata: ${data}\n\n`;

/** Asks the source only when the client is waiting for data, so what is pending lives in the source and can be bounded there. */
export function streamLive(c: Context, { heartbeatMs, ping, open }: LiveOptions): Response {
  c.header("Content-Type", "text/event-stream");
  c.header("Cache-Control", "no-cache");
  c.header("Connection", "keep-alive");
  c.header("Transfer-Encoding", "chunked");

  const signal = c.req.raw.signal;
  const encoder = new TextEncoder();
  let closed = false;
  // Sticky, because an event can land while `next` is still working and nobody waits yet.
  let woken = false;
  let endWait = (): void => undefined;
  let end = (): void => undefined;
  const wake = (): void => {
    woken = true;
    endWait();
  };
  // Subscribes now and not on the first read, so nothing that happens in between is missed.
  const source = open(wake);
  const close = (): void => {
    if (closed) return;
    closed = true;
    signal.removeEventListener("abort", end);
    wake();
    source.close();
  };
  const nextText = async (): Promise<string> => {
    for (;;) {
      woken = false;
      const messages = await source.next();
      if (messages.length || closed) return messages.map(formatLiveMessage).join("");
      if (!woken) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, heartbeatMs);
          endWait = () => (clearTimeout(timer), resolve());
        });
      }
      if (closed) return "";
      if (!woken) return ping;
    }
  };

  const body = new ReadableStream<Uint8Array>(
    {
      start(controller) {
        end = () => {
          if (closed) return;
          close();
          controller.close();
        };
        if (signal.aborted) end();
        else signal.addEventListener("abort", end, { once: true });
      },
      async pull(controller) {
        try {
          const text = await nextText();
          if (!closed) controller.enqueue(encoder.encode(text));
        } catch (error) {
          console.error(error);
          end();
        }
      },
      cancel: close,
    },
    // No read-ahead: a buffered message could no longer be replaced by a newer one.
    { highWaterMark: 0 },
  );
  return c.newResponse(body);
}
