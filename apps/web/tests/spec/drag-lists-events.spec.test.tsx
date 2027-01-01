import { afterEach, describe, expect, test } from "bun:test";
import { API, DIAGRAM_EVENT, DIAGRAM_PING_EVENT, emptyDiagram } from "@bifrost/shared";
import type { FakeProject } from "../fake-api";
import { mountApp, type MountedApp } from "../mount-app";

const orders: FakeProject = {
  id: "894fbe5d-bcb4-4c78-a74a-0631fb23fb7f",
  name: "Orders shop",
  diagram: { ...emptyDiagram("Orders shop"), nodes: [{ id: "n1", kind: "lambda", name: "take-order", position: { x: 0, y: 0 } }], updatedAt: "2026-12-02T10:00:00.000Z" },
};
const billing: FakeProject = { id: "2c1d7a90-53de-4f0b-9b1e-6d0f3a7c8e42", name: "Billing reports", diagram: emptyDiagram("Billing reports") };

let app: MountedApp | null = null;
const restores: (() => void)[] = [];

afterEach(async () => {
  for (const restore of restores.splice(0).reverse()) restore();
  await app?.unmount();
  app = null;
});

const q = (selector: string): HTMLElement | null => document.querySelector<HTMLElement>(selector);
const blocks = (): number => document.querySelectorAll(".react-flow__node").length;
const pause = (ms = 60): Promise<void> => app!.perform(() => Bun.sleep(ms));

async function click(selector: string): Promise<void> {
  await app!.waitFor(() => q(selector) !== null, selector);
  await app!.perform(() => q(selector)!.click());
}

async function openOrders(): Promise<void> {
  // The fake API has no diagram save, and a failed save would be recovered by a later case.
  localStorage.clear();
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) =>
    init?.method === "PUT" && String(input).endsWith(API.diagram(orders.id)) ? Response.json({ updatedAt: "2027-01-01T00:00:00.000Z" }) : real(input as string, init)) as typeof fetch;
  await click(`a.project-open[href="/projects/${orders.id}"]`);
  await app!.waitFor(() => blocks() === 1 && q('[data-testid="blocks-toggle"]') !== null, "the canvas");
  // The app remembers a closed sidebar from an earlier case.
  if (!q('button[data-kind="lambda"]')) await click('[data-testid="blocks-toggle"]');
  await app!.waitFor(() => q('button[data-kind="lambda"]') !== null, "the Blocks sidebar");
  await pause();
}

// --- Block drag ---

/** happy-dom has no layout, so every element measures as the whole window and any point is over the canvas. */
function giveTheCanvasASize(): void {
  const rect = Element.prototype.getBoundingClientRect;
  const fromPoint = document.elementFromPoint;
  Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 1200, 800);
  document.elementFromPoint = () => q(".react-flow__pane");
  restores.push(() => {
    Element.prototype.getBoundingClientRect = rect;
    document.elementFromPoint = fromPoint;
  });
}

async function pointer(type: "pointerdown" | "pointermove" | "pointerup" | "pointercancel", target: Element, at: number): Promise<void> {
  const init = { bubbles: true, cancelable: true, composed: true, pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, buttons: type === "pointerup" ? 0 : 1, clientX: at, clientY: at };
  await app!.perform(() => void target.dispatchEvent(new PointerEvent(type, init)));
}

const dragging = (): boolean => document.body.classList.contains("dragging-block");

async function startDrag(): Promise<HTMLElement> {
  const item = q('button[data-kind="lambda"]')!;
  await pointer("pointerdown", item, 20);
  await pointer("pointermove", item, 200);
  await pointer("pointermove", item, 400);
  expect({ draggingBeforeInterruption: dragging() }).toEqual({ draggingBeforeInterruption: true });
  return item;
}

async function closeSidebar(): Promise<void> {
  await app!.perform(() => void document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "b", code: "KeyB", ctrlKey: true, bubbles: true })));
  await app!.waitFor(() => q('button[data-kind="lambda"]') === null, "the Blocks sidebar to close");
}

// --- Home list ---

interface ListRequest {
  answer(names: readonly string[]): Promise<void>;
  fail(): Promise<void>;
}

/** Renames "Billing reports" and deletes "Orders shop", holding the list request that follows each. */
async function renameThenDelete(): Promise<[ListRequest, ListRequest]> {
  app = await mountApp({ path: "/", projects: [orders, billing] });
  await app.waitFor(() => document.querySelectorAll('[data-testid="project-card"]').length === 2, "the projects list");
  const real = globalThis.fetch;
  const listed = (await (await real(API.projects)).json()) as { root: string; projects: { id: string; name: string }[] };
  const held: ListRequest[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const request = typeof input === "object" && "url" in input ? input : null;
    const path = new URL(request?.url ?? String(input), location.href).pathname;
    const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
    if (method !== "GET" && path.startsWith(`${API.projects}/`)) {
      return Response.json(listed.projects.find((p) => path.startsWith(API.project(p.id))));
    }
    if (method !== "GET" || path !== API.projects) return real(input as string, init);
    return new Promise<Response>((resolve, reject) => {
      const settle = async (done: () => void): Promise<void> => {
        await app!.perform(async () => {
          done();
          await Bun.sleep(40);
        });
      };
      init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
      held.push({
        answer: (names) => settle(() => resolve(Response.json({ root: listed.root, projects: listed.projects.filter((p) => names.includes(p.name)) }))),
        fail: () => settle(() => resolve(Response.json({ error: "list failed" }, { status: 500 }))),
      });
    });
  }) as typeof fetch;
  restores.push(() => void (globalThis.fetch = real));

  const row = (project: FakeProject): string => `[data-project-id="${project.id}"]`;
  await click(`${row(billing)} [data-testid="rename-project"]`);
  await app.perform(() => {
    const field = q('[data-testid="rename-input"]') as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, "Billing v2");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await click('[data-testid="rename-save"]');
  await app.waitFor(() => held.length === 1, "the list request after the rename");
  await click(`${row(orders)} [data-testid="delete-project"]`);
  await click('[data-testid="delete-project-confirm"]');
  await app.waitFor(() => held.length === 2, "the list request after the delete");
  return [held[0]!, held[1]!];
}

const shownProjects = (): string[] => [...document.querySelectorAll('[data-testid="project-card"] a.project-open')].map((a) => a.textContent ?? "");
const LIST_ERROR = "Couldn't connect to Bifrost.";
const BOTH = ["Orders shop", "Billing reports"];
const ONLY_BILLING = ["Billing reports"];

// --- Live events ---

class FakeEventSource {
  static all: FakeEventSource[] = [];
  onopen: ((event: Event) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onmessage: ((event: Event) => void) | null = null;
  readyState = 1;
  private listeners = new Map<string, ((event: Event) => void)[]>();
  constructor(readonly url: string) {
    FakeEventSource.all.push(this);
  }
  addEventListener(type: string, listener: (event: Event) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  removeEventListener(type: string, listener: (event: Event) => void): void {
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter((l) => l !== listener));
  }
  close(): void {
    this.readyState = 2;
  }
  listens(type: string): boolean {
    return this.listeners.has(type);
  }
  /** Delivers an event and returns what its listeners threw. */
  emit(type: string, data: string): string[] {
    const event = new MessageEvent(type, { data });
    const thrown: string[] = [];
    for (const listener of this.listeners.get(type) ?? []) {
      try {
        listener(event);
      } catch (error) {
        thrown.push(String(error));
      }
    }
    return thrown;
  }
}

/** Timers of 5 s or more fire after 150 ms, so a silent stream times out within the test. */
function shortenLongTimers(): void {
  const original = { setTimeout: globalThis.setTimeout, setInterval: globalThis.setInterval };
  const shorten = (timer: (handler: () => void, ms?: number) => unknown) => (handler: () => void, ms?: number) => timer(handler, ms !== undefined && ms >= 5_000 ? 150 : ms);
  Object.assign(globalThis, { setTimeout: shorten(original.setTimeout), setInterval: shorten(original.setInterval) });
  restores.push(() => void Object.assign(globalThis, original));
}

describe("block drag", () => {
  test("closing the Blocks sidebar or leaving the project mid-drag leaves body without the dragging-block class, also after the pointer moves again", async () => {
    for (const how of ["close the sidebar", "leave the project"]) {
      app = await mountApp({ path: "/", projects: [orders] });
      giveTheCanvasASize();
      await openOrders();
      await startDrag();
      if (how === "close the sidebar") await closeSidebar();
      else await click('[data-testid="back-home"]');
      const afterUnmount = dragging();
      await pointer("pointermove", document.body, 500);
      expect({ how, afterUnmount, afterMove: dragging() }).toEqual({ how, afterUnmount: false, afterMove: false });
      for (const restore of restores.splice(0).reverse()) restore();
      await app.unmount();
      app = null;
    }
  });

  test("after the Blocks sidebar closes mid-drag, releasing or cancelling the pointer adds no block (an uninterrupted drag adds 1, a cancelled one 0)", async () => {
    app = await mountApp({ path: "/", projects: [orders] });
    giveTheCanvasASize();
    await openOrders();

    await pointer("pointerup", await startDrag(), 400);
    await pause();
    const afterNormalDrag = blocks();
    await pointer("pointercancel", await startDrag(), 400);
    await pause();
    const afterCancelledDrag = blocks();
    expect({ afterNormalDrag, afterCancelledDrag }).toEqual({ afterNormalDrag: 2, afterCancelledDrag: 2 });

    for (const end of ["pointerup", "pointercancel"] as const) {
      await startDrag();
      await closeSidebar();
      await pointer(end, q(".react-flow__pane")!, 400);
      await pause();
      expect({ end, blocksOnCanvas: blocks() }).toEqual({ end, blocksOnCanvas: 2 });
      await click('[data-testid="blocks-toggle"]');
      await app.waitFor(() => q('button[data-kind="lambda"]') !== null, "the Blocks sidebar to reopen");
    }
  });
});

describe("Home project list", () => {
  test("when the list request after a delete answers before the older one after a rename, the list stays ['Billing reports'] and the deleted project does not come back", async () => {
    const [older, newer] = await renameThenDelete();
    await newer.answer(ONLY_BILLING);
    expect({ list: shownProjects() }).toEqual({ list: ONLY_BILLING });
    await older.answer(BOTH);
    expect({ list: shownProjects() }).toEqual({ list: ONLY_BILLING });
  });

  test("an older list request that fails after a newer one succeeded keeps the list ['Billing reports'] with no error replacing it", async () => {
    const [older, newer] = await renameThenDelete();
    await newer.answer(ONLY_BILLING);
    await older.fail();
    expect({ list: shownProjects(), showsError: document.body.textContent!.includes(LIST_ERROR) }).toEqual({ list: ONLY_BILLING, showsError: false });
  });

  test("when the latest list request fails, Home shows its error, and an older success arriving later does not replace it", async () => {
    const [older, newer] = await renameThenDelete();
    await newer.fail();
    const errorShown = (): boolean => document.querySelector("main")!.textContent!.includes(LIST_ERROR);
    const onFailure = errorShown();
    await older.answer(BOTH);
    expect({ onFailure, afterOlderAnswer: errorShown(), list: shownProjects() }).toEqual({ onFailure: true, afterOlderAnswer: true, list: [] });
  });
});

describe("live diagram events", () => {
  test("events with invalid JSON or the wrong shape throw nothing and leave the canvas unchanged; the next valid one is applied on the same connection, which still reconnects after going silent", async () => {
    app = await mountApp({ path: "/", projects: [orders] });
    const silent = globalThis.EventSource;
    FakeEventSource.all = [];
    Object.assign(globalThis, { EventSource: FakeEventSource });
    restores.push(() => void Object.assign(globalThis, { EventSource: silent }));
    await openOrders();
    const stream = () => FakeEventSource.all.find((s) => s.readyState !== 2 && s.listens(DIAGRAM_EVENT));
    await app.waitFor(() => stream() !== undefined, "the diagram stream");
    const source = stream()!;
    await app.perform(() => {
      source.onopen?.(new Event("open"));
      source.emit("open", "");
    });
    const canvas = (): string => [...document.querySelectorAll(".react-flow__node")].map((n) => n.textContent).join("|");
    const before = canvas();

    for (const data of ["{not json", "null", "42", "{}", '{"nodes":"x"}', '{"diagram":null}']) {
      let thrown: string[] = [];
      await app.perform(() => void (thrown = source.emit(DIAGRAM_EVENT, data)));
      await pause(20);
      expect({ data, thrown, canvas: canvas() }).toEqual({ data, thrown: [], canvas: before });
    }

    const next = {
      ...orders.diagram,
      nodes: [...orders.diagram.nodes, { id: "n2", kind: "sqs", name: "order-queue", position: { x: 300, y: 0 } }],
      updatedAt: "2027-01-01T12:00:00.000Z",
    };
    shortenLongTimers();
    await app.perform(() => void source.emit(DIAGRAM_EVENT, JSON.stringify({ diagram: next, writer: "mcp" })));
    await app.waitFor(() => canvas().includes("order-queue"), "the valid event to show order-queue on the canvas");
    await app.perform(() => void source.emit(DIAGRAM_PING_EVENT, ""));
    expect({ sameConnection: source.readyState !== 2 }).toEqual({ sameConnection: true });
    const opened = FakeEventSource.all.length;
    // A silence check may compare clock times instead of re-arming a timer.
    const now = Date.now;
    Date.now = () => now() + 10 * 60_000;
    restores.push(() => void (Date.now = now));
    for (let waited = 0; FakeEventSource.all.length === opened && waited < 8_000; waited += 100) await pause(100);
    expect({ silentStreamClosed: source.readyState === 2, reconnected: FakeEventSource.all.length > opened }).toEqual({ silentStreamClosed: true, reconnected: true });
  }, 20_000);
});
