import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { DIAGRAM_BASE_REVISION_HEADER, emptyDiagram, type Diagram } from "@bifrost/shared";
import * as React from "react";
import { createFakeApi } from "../fake-api";
import { run } from "../helpers";

const ORDERS = "894fbe5d-bcb4-4c78-a74a-0631fb23fb7f";
const BILLING = "2c1d7a90-53de-4f0b-9b1e-6d0f3a7c8e42";
const TICKET = "SECRET-TICKET-9931";
const RAW_ERROR = "zz-raw-server-error at zzStack (server.ts:1:1)";

const MESSAGES = {
  handoff: "Couldn't download the handoff.",
  status: "Deploy status may be out of date.",
  profiles: "Couldn't load your AWS profiles.",
  history: "Couldn't load the run history.",
  keys: "Couldn't load the saved keys.",
  tools: "Couldn't check the installed tools.",
  save: "Your last change wasn't saved.",
};
type Name = keyof typeof MESSAGES;

interface Input {
  storage?: Record<string, string>;
  server?: Record<string, Diagram>;
}

const [scenario = "", rawInput = "{}"] = process.argv.slice(2);
const input = JSON.parse(rawInput) as Input;

const block = (id: string, name: string, x = 0) => ({ id, kind: "lambda" as const, name, position: { x, y: 0 } });
const initial = (name: string, blockName: string): Diagram => ({
  ...emptyDiagram(name),
  nodes: [block(`${blockName}-id`, blockName)],
  updatedAt: "2026-12-02T10:00:00.000Z",
});
const server: Record<string, Diagram> = input.server ?? {
  [ORDERS]: initial("Orders shop", "take-order"),
  [BILLING]: initial("Billing reports", "send-invoice"),
};
let revision = Date.parse("2027-01-01T00:00:00.000Z") + (input.server ? 100_000 : 0);
const nextRevision = () => new Date((revision += 1000)).toISOString();

const faults = new Map<string, { how: "500" | "down"; timesLeft?: number }>();
const calls: string[] = [];
const count = (key: string) => calls.filter((c) => c === key).length;

let hasRun = false;
const sources: FakeEventSource[] = [];
class FakeEventSource {
  onopen: ((e: Event) => void) | null = null;
  onerror: ((e: Event) => void) | null = null;
  onmessage: ((e: Event) => void) | null = null;
  readyState = 1;
  listeners: Record<string, ((e: Event) => void)[]> = {};
  constructor(public url: string) {
    sources.push(this);
  }
  addEventListener(type: string, listener: (e: Event) => void) {
    (this.listeners[type] ??= []).push(listener);
  }
  removeEventListener() {}
  close() {
    this.readyState = 2;
  }
  fail() {
    this.readyState = 2;
    const event = new Event("error");
    this.onerror?.(event);
    for (const listener of this.listeners.error ?? []) listener(event);
  }
}

const logged: string[] = [];
for (const method of ["log", "info", "warn", "error", "debug"] as const) {
  console[method] = (...args: unknown[]) => {
    logged.push(args.map((a) => (a instanceof Error ? `${a.message} ${a.stack}` : typeof a === "string" ? a : Bun.inspect(a))).join(" "));
  };
}

const NativeResponse = globalThis.Response;
const api = createFakeApi(
  [
    { id: ORDERS, name: "Orders shop", diagram: server[ORDERS]! },
    { id: BILLING, name: "Billing reports", diagram: server[BILLING]! },
  ],
  NativeResponse,
);

async function fakeFetch(target: string | URL | Request, init?: RequestInit): Promise<Response> {
  const request = typeof target === "object" && "url" in target ? target : null;
  const url = new URL(request?.url ?? String(target), location.href);
  const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
  const [, projectId, rest = ""] = /^\/api\/projects\/([^/]+)\/?(.*)$/.exec(url.pathname) ?? [];
  const key = `${method} ${projectId ? rest : url.pathname.replace("/api/", "")}`;
  calls.push(key);

  const fault = faults.get(key);
  if (fault && fault.timesLeft !== 0) {
    if (fault.timesLeft !== undefined) fault.timesLeft--;
    if (fault.how === "down") throw new TypeError("Failed to fetch");
    return NativeResponse.json({ error: RAW_ERROR }, { status: 500 });
  }
  if (key === "POST access/ticket") return NativeResponse.json({ ticket: TICKET });
  if (projectId && rest === "diagram") {
    const current = server[projectId]!;
    if (method === "GET") return NativeResponse.json(current);
    const headers = new Headers(init?.headers ?? request?.headers);
    const base = headers.get(DIAGRAM_BASE_REVISION_HEADER);
    if (base && base !== current.updatedAt) return NativeResponse.json({ error: "The project has a newer version." }, { status: 409 });
    const body = JSON.parse(String(init?.body ?? (await request!.text()))) as Diagram;
    server[projectId] = { ...body, updatedAt: nextRevision() };
    return NativeResponse.json({ updatedAt: server[projectId]!.updatedAt });
  }
  if (key === "GET deploy/runs") return NativeResponse.json({ runs: hasRun ? [run({ id: "r1", status: "succeeded" })] : [] });
  const response = await api.fetch(target, init);
  if (key === "GET deploy" && hasRun) {
    return NativeResponse.json({ ...((await response.json()) as object), run: run({ id: "r1", status: "succeeded" }) });
  }
  return response;
}

const act = (action: () => unknown) => React.act(async () => void (await action()));
const sleep = (ms: number) => act(() => Bun.sleep(ms));
async function until(isReady: () => boolean, ms = 4000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!isReady() && Date.now() < deadline) await sleep(20);
}
const q = (selector: string) => document.querySelector<HTMLElement>(selector);
const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const label = (el: HTMLElement) => `${el.getAttribute("aria-label") ?? ""} ${el.textContent ?? ""}`.trim();
const shown = (name: Name) => (document.body.textContent ?? "").split(MESSAGES[name]).length - 1;
const canvas = () => all(".canvas").map((c) => c.textContent).join("");
const panel = () => q('[data-testid="deploy-panel"]')?.textContent ?? "";

async function click(target: HTMLElement | null | undefined, what: string): Promise<void> {
  if (!target) throw new Error(`Nothing to click: ${what}`);
  await act(() => target.click());
}

function messageElement(name: Name): HTMLElement | undefined {
  return all("body *").find((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.includes(MESSAGES[name])));
}
function nearestButtonOfMessage(name: Name, wanted: RegExp): HTMLElement | undefined {
  for (let at = messageElement(name); at && at !== document.body; at = at.parentElement ?? undefined) {
    const found = [...at.querySelectorAll<HTMLElement>("button")].find((b) => wanted.test(label(b)));
    if (found) return found;
  }
  return undefined;
}
const retry = (name: Name) => click(nearestButtonOfMessage(name, /retry/i), `the 'Retry' button of "${MESSAGES[name]}"`);

async function open(projectId: string, blockName?: string): Promise<void> {
  await click(q(`a.project-open[href="/projects/${projectId}"]`), "the project card");
  await until(() => !!q(".react-flow__node") && (!blockName || canvas().includes(blockName)));
  await sleep(150);
}
async function goHome(): Promise<void> {
  await click(q('[data-testid="back-home"]'), "back to projects");
  await until(() => all('[data-testid="project-card"]').length === 2);
}
async function typeBlockName(name: string): Promise<void> {
  if (!q('[data-testid="prop-blockName"]')) {
    await click(q(".react-flow__node"), "the block");
    if (!q('[data-testid="prop-blockName"]')) await click(q('[data-testid="open-properties"]'), "Properties");
  }
  const field = q('[data-testid="prop-blockName"]') as HTMLInputElement;
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, name);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const savedNames = () => server[ORDERS]!.nodes.map((n) => n.name).sort();
const dumpStorage = () => Object.fromEntries(Array.from({ length: localStorage.length }, (_, i) => [localStorage.key(i)!, localStorage.getItem(localStorage.key(i)!)!]));

async function mount(path: string): Promise<void> {
  GlobalRegistrator.register({ url: `http://127.0.0.1:47210${path}` });
  for (const [key, value] of Object.entries(input.storage ?? {})) localStorage.setItem(key, value);
  globalThis.fetch = fakeFetch as typeof fetch;
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, EventSource: FakeEventSource });
  const { createRoot } = await import("react-dom/client");
  const { App } = await import("../../src/App");
  const container = document.createElement("div");
  document.body.append(container);
  await act(() => createRoot(container).render(<App />));
}

async function openOrdersDirectly(): Promise<void> {
  await mount(`/projects/${ORDERS}`);
  await until(() => canvas().includes("take-order"));
  await sleep(150);
}

async function openProjectsList(): Promise<void> {
  await mount("/");
  await until(() => all('[data-testid="project-card"]').length === 2);
}

const scenarios: Record<string, () => Promise<unknown>> = {
  async loads() {
    for (const key of ["GET deploy", "GET deploy/profiles", "GET service-keys", "GET system/tools"]) faults.set(key, { how: "500" });
    await openOrdersDirectly();
    await click(q('[data-testid="deploy-toggle"]'), "Runs");
    const names = ["status", "profiles", "keys", "tools"] as const;
    await until(() => names.every((n) => shown(n) > 0));
    await sleep(300);
    return {
      ...Object.fromEntries(names.map((n) => [n, shown(n)])),
      rawServerErrorShown: document.body.textContent!.includes("zz-raw-server-error"),
    };
  },

  async retry() {
    hasRun = true;
    faults.set("GET deploy/runs", { how: "down" });
    await openOrdersDirectly();
    await click(q('[data-testid="deploy-toggle"]'), "Runs");
    await until(() => shown("history") > 0);
    const appeared = shown("history");
    let before = count("GET deploy/runs");
    await retry("history");
    await until(() => count("GET deploy/runs") > before);
    await sleep(200);
    const failedAgain = { requestRepeated: count("GET deploy/runs") > before, copies: shown("history") };
    faults.clear();
    before = count("GET deploy/runs");
    await retry("history");
    await until(() => shown("history") === 0);
    return {
      appeared,
      failedAgain,
      worked: { requestRepeated: count("GET deploy/runs") > before, copies: shown("history"), runOnScreen: panel().includes("Deployed") },
    };
  },

  async refresh() {
    hasRun = true;
    await openOrdersDirectly();
    await click(q('[data-testid="deploy-toggle"]'), "Runs");
    await until(() => panel().includes("Deployed"));
    faults.set("GET deploy", { how: "500" });
    faults.set("GET deploy/runs", { how: "500" });
    const statusBefore = count("GET deploy");
    const runsBefore = count("GET deploy/runs");
    for (const name of ["first-edit", "second-edit"]) {
      const before = count("GET deploy");
      await typeBlockName(name);
      await until(() => count("GET deploy") > before);
      await sleep(300);
    }
    await click(q('[data-testid="deploy-toggle"]'), "Runs (close)");
    await click(q('[data-testid="deploy-toggle"]'), "Runs (open)");
    await sleep(400);
    return {
      statusFailedAtLeastTwice: count("GET deploy") - statusBefore >= 2,
      statusMessages: shown("status"),
      historyMessagesMatchFailure: shown("history") === (count("GET deploy/runs") > runsBefore ? 1 : 0),
      regionStillOnScreen: panel().includes("us-east-1"),
      runStillOnScreen: panel().includes("Deployed"),
    };
  },

  async handoff() {
    await openOrdersDirectly();
    faults.set("POST access/ticket", { how: "500" });
    let downloads = 0;
    const nativeClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      if (this.href.includes("handoff.zip")) downloads++;
      else nativeClick.call(this);
    };
    const download = async () => {
      await click(q('[data-testid="command-palette-open"]'), "Search");
      await click(all('button, a, [role="option"]').find((b) => /download handoff/i.test(label(b))), "'Download handoff .zip'");
      await sleep(100);
    };
    await download();
    await until(() => shown("handoff") > 0);
    await download();
    await sleep(300);
    const copies = shown("handoff");
    const announced = !!messageElement("handoff")?.closest('[role="alert"], [role="status"], [role="log"], [aria-live="polite"], [aria-live="assertive"]');
    const keyboard = (b: HTMLElement | undefined) => !!b && b.tabIndex >= 0 && !(b as HTMLButtonElement).disabled;
    const dismiss = nearestButtonOfMessage("handoff", /dismiss|close/i);
    const retryReachable = keyboard(nearestButtonOfMessage("handoff", /retry/i));
    const dismissReachable = keyboard(dismiss);
    await click(dismiss, "the dismiss button of the handoff message");
    await sleep(100);
    const afterDismiss = shown("handoff");
    await download();
    await until(() => shown("handoff") > 0);
    faults.clear();
    const before = downloads;
    await retry("handoff");
    await until(() => shown("handoff") === 0);
    await until(() => downloads > before);
    return { copies, announced, retryReachable, dismissReachable, afterDismiss, retryDownloadsAgain: downloads > before, afterRetryWorks: shown("handoff") };
  },

  async retryOnce() {
    await openOrdersDirectly();
    faults.set("PUT diagram", { how: "500", timesLeft: 1 });
    await typeBlockName("renamed-order");
    await goHome();
    await until(() => savedNames().includes("renamed-order"), 6000);
    await sleep(300);
    const saved = savedNames();
    const messages = shown("save");
    await open(ORDERS);
    return { saveAttempts: count("PUT diagram"), saved, messages: messages + shown("save"), onCanvas: canvas().includes("renamed-order") };
  },

  async lost() {
    await openOrdersDirectly();
    faults.set("PUT diagram", { how: "500" });
    await typeBlockName("renamed-order");
    await goHome();
    await until(() => count("PUT diagram") >= 2, 6000);
    await sleep(300);
    return { attempts: count("PUT diagram"), storage: dumpStorage(), server };
  },

  async recover() {
    faults.set("PUT diagram", { how: "500" });
    await openProjectsList();
    await open(ORDERS);
    await until(() => canvas().includes("renamed-order") && shown("save") > 0);
    const reopened = { changeOnCanvas: canvas().includes("renamed-order"), messages: shown("save") };
    await goHome();
    await open(BILLING, "send-invoice");
    const otherProject = {
      ownBlock: canvas().includes("send-invoice"),
      keptChange: canvas().includes("renamed-order") || server[BILLING]!.nodes.some((n) => n.name === "renamed-order"),
    };
    await goHome();
    await open(ORDERS);
    await until(() => shown("save") > 0);
    faults.clear();
    await retry("save");
    await until(() => shown("save") === 0 && savedNames().includes("renamed-order"));
    const retried = { messages: shown("save"), saved: savedNames() };
    return { reopened, otherProject, retried, storage: dumpStorage(), server };
  },

  async saved() {
    await openProjectsList();
    await open(ORDERS);
    await sleep(500);
    return { messages: shown("save"), changeOnCanvas: canvas().includes("renamed-order") };
  },

  async conflict() {
    await openOrdersDirectly();
    const current = server[ORDERS]!;
    server[ORDERS] = { ...current, nodes: [...current.nodes, block("elsewhere-id", "made-elsewhere", 320)], updatedAt: nextRevision() };
    await typeBlockName("renamed-order");
    await goHome();
    await until(() => savedNames().includes("renamed-order"), 3000);
    await sleep(300);
    return { storage: dumpStorage(), server };
  },

  async merged() {
    await openProjectsList();
    await open(ORDERS);
    await until(() => canvas().includes("renamed-order") && canvas().includes("made-elsewhere"));
    const onCanvas = { kept: canvas().includes("renamed-order"), newer: canvas().includes("made-elsewhere") };
    if (nearestButtonOfMessage("save", /retry/i)) await retry("save");
    await until(() => savedNames().join() === "made-elsewhere,renamed-order");
    return { onCanvas, saved: savedNames() };
  },

  async live() {
    await openOrdersDirectly();
    await until(() => sources.length > 0);
    const before = { sources: sources.length, logged: logged.length };
    faults.set("POST access/ticket", { how: "down" });
    for (const source of [...sources]) source.fail();
    await sleep(500);
    faults.clear();
    await until(() => sources.length > before.sources, 8000);
    await sleep(200);
    return {
      reconnected: sources.length > before.sources,
      consoleEntry: logged.length > before.logged,
      ticketInConsole: logged.some((line) => line.includes(TICKET)),
      messages: (Object.keys(MESSAGES) as Name[]).filter((n) => shown(n) > 0),
    };
  },
};

try {
  const result = await scenarios[scenario]!();
  process.stdout.write(`\nRESULT ${JSON.stringify(result)}\n`);
  process.exit(0);
} catch (error) {
  process.stdout.write(`\nFAILURE ${(error as Error).message}\n`);
  process.exit(1);
}
