import { ACCESS_API, API_TICKET_PARAM, API_TOKEN_ERROR, API_TOKEN_HEADER, API_TOKEN_META, type AccessTicketResponse, type ErrorResponse } from "@bifrost/shared";

const token = document.querySelector<HTMLMetaElement>(`meta[name="${API_TOKEN_META}"]`)?.content ?? "";

const RELOAD_KEY = "bifrost-token-reload";
const RELOAD_GAP_MS = 10_000;

async function reloadOnStaleToken(res: Response): Promise<void> {
  if (res.status !== 401 || !token) return;
  const body = (await res.clone().json().catch(() => null)) as ErrorResponse | null;
  if (body?.code !== API_TOKEN_ERROR) return;
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
    if (Date.now() - last < RELOAD_GAP_MS) return;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    return;
  }
  location.reload();
}

const SAFE = new Set(["GET", "HEAD"]);

export async function sendWithToken(path: string, init: RequestInit = {}): Promise<Response> {
  const method = (init.method ?? "GET").toUpperCase();
  const headers = new Headers(init.headers);
  if (token) headers.set(API_TOKEN_HEADER, token);
  if (!SAFE.has(method) && !headers.has("content-type")) headers.set("content-type", "application/json");
  return fetch(path, { ...init, headers });
}

export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const res = await sendWithToken(path, init);
  await reloadOnStaleToken(res);
  return res;
}

export async function ticketUrl(path: string): Promise<string> {
  const res = await apiFetch(ACCESS_API.ticket, { method: "POST", body: "{}" });
  if (!res.ok) throw new Error(`POST ${ACCESS_API.ticket} failed: ${res.status}`);
  const { ticket } = (await res.json()) as AccessTicketResponse;
  return `${path}${path.includes("?") ? "&" : "?"}${API_TICKET_PARAM}=${encodeURIComponent(ticket)}`;
}

export interface EventStream {
  close(): void;
}

export interface EventStreamOptions {
  name: string;
  on: Record<string, (data: string) => void>;
  onOpen?: () => void;
  reconnectMs?: number;
}

export const logDisconnected = (name: string): void => console.warn(`Live updates (${name}) disconnected. Reconnecting.`);

export function openEventStream(path: string, options: EventStreamOptions): EventStream {
  const reconnectMs = options.reconnectMs ?? 3000;
  let source: EventSource | null = null;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let closed = false;
  const schedule = (): void => {
    source?.close();
    source = null;
    if (!closed && !retry) retry = setTimeout(connect, reconnectMs);
  };
  async function connect(): Promise<void> {
    retry = null;
    let url: string;
    try {
      url = await ticketUrl(path);
    } catch {
      if (!closed) logDisconnected(options.name);
      return schedule();
    }
    if (closed) return;
    const es = new EventSource(url);
    source = es;
    for (const [event, handler] of Object.entries(options.on)) es.addEventListener(event, (e) => handler((e as MessageEvent<string>).data));
    es.onopen = () => options.onOpen?.();
    es.onerror = () => {
      if (source !== es) return;
      logDisconnected(options.name);
      schedule();
    };
  }
  void connect();
  return {
    close() {
      closed = true;
      if (retry) clearTimeout(retry);
      source?.close();
      source = null;
    },
  };
}

export async function downloadApiFile(path: string): Promise<void> {
  const a = document.createElement("a");
  a.href = await ticketUrl(path);
  a.download = "";
  a.click();
}
