import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { join } from "node:path";
import { format } from "node:util";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { emptyDiagram } from "@bifrost/shared";
import { createElement, type FunctionComponent } from "react";
import type { FakeProject } from "../fake-api";
import { mountApp, type MountedApp } from "../mount-app";

const MESSAGE = "Something went wrong on this screen.";
const ERROR_TEXT = "bifrost-render-crash";
const STACK_FRAME = "bifrostCrashFrame";

function project(id: string, name: string, blockName: string): FakeProject {
  const node = { id: `${id}-block`, kind: "lambda" as const, name: blockName, position: { x: 0, y: 0 } };
  return { id, name, diagram: { ...emptyDiagram(name), nodes: [node] } };
}
const ORDERS = project("894fbe5d-bcb4-4c78-a74a-0631fb23fb7f", "Orders shop", "take-order");
const BILLING = project("2c1d7a90-53de-4f0b-9b1e-6d0f3a7c8e42", "Billing reports", "send-invoice");

let crash: "orders-canvas" | "home" | null = null;

function explode(): never {
  const error = new Error(ERROR_TEXT);
  error.stack = `Error: ${ERROR_TEXT}\n    at ${STACK_FRAME} (crash.tsx:1:1)`;
  throw error;
}

async function makeExportCrashable(specifier: string, name: string, shouldCrash: () => boolean): Promise<void> {
  const path = Bun.resolveSync(specifier, join(import.meta.dir, "../../src"));
  const real = { ...((await import(path)) as Record<string, unknown>) };
  const Real = real[name] as FunctionComponent<object>;
  const Faulty = (props: object) => {
    if (shouldCrash()) explode();
    return createElement(Real, props);
  };
  mock.module(path, () => ({ ...real, [name]: Faulty }));
}

let app: MountedApp | null = null;
let logged: string[] = [];
const originals = { error: console.error, warn: console.warn };

beforeAll(async () => {
  GlobalRegistrator.register({ url: "http://127.0.0.1:47210/" });
  try {
    await makeExportCrashable("@xyflow/react", "ReactFlow", () => crash === "orders-canvas" && location.pathname.includes(ORDERS.id));
    await makeExportCrashable("./projects/ProjectRow", "ProjectRow", () => crash === "home");
  } finally {
    await GlobalRegistrator.unregister();
  }
});

beforeEach(() => {
  logged = [];
  console.error = console.warn = (...args: unknown[]) => {
    logged.push(format(...args));
  };
});

afterEach(async () => {
  crash = null;
  await app?.unmount().catch(() => {});
  app = null;
  Object.assign(console, originals);
});

afterAll(() => {
  crash = null;
});

const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const button = (label: string | RegExp): HTMLElement | undefined =>
  all("button").find((b) => {
    const text = b.textContent?.trim() ?? "";
    return typeof label === "string" ? text === label : label.test(text);
  });
const cards = (): number => all('[data-testid="project-card"]').length;
const canvasText = (): string => all(".canvas").map((c) => c.textContent).join("");

async function settle(isReady: () => boolean): Promise<void> {
  await app!.waitFor(isReady, "the screen").catch(() => {});
}

async function click(target: HTMLElement | undefined, what: string): Promise<void> {
  if (!target) throw new Error(`Nothing to click: ${what}`);
  await app!.perform(() => target.click());
}

const errorScreen = () => ({
  message: document.body.textContent?.includes(MESSAGE) ?? false,
  backButton: button("Back to projects") !== undefined,
  reloadButton: button("Reload") !== undefined,
});
const SHOWN = { message: true, backButton: true, reloadButton: true };

async function openCrashed(where: "orders-canvas" | "home"): Promise<void> {
  crash = where;
  app = await mountApp({ path: where === "home" ? "/" : `/projects/${ORDERS.id}`, projects: [ORDERS, BILLING] });
  await settle(() => errorScreen().message);
}

async function browserGoesTo(path: string): Promise<void> {
  await app!.perform(() => {
    history.replaceState(null, "", path);
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
}

function isShown(text: string): boolean {
  return all("body *")
    .filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.includes(text)))
    .some((el) => {
      for (let at: HTMLElement | null = el; at; at = at.parentElement) {
        if (at.hidden || at.style.display === "none") return false;
        if (at.tagName === "DETAILS" && !(at as HTMLDetailsElement).open && !el.closest("summary")) return false;
      }
      return true;
    });
}

describe("error screen", () => {
  test("a project page that throws while rendering shows the message, 'Back to projects' and 'Reload', keeps the top bar's 'MCP' button and logs the error to the console", async () => {
    await openCrashed("orders-canvas");
    expect({
      ...errorScreen(),
      topBarMcpButton: button(/^MCP/) !== undefined,
      errorInConsole: logged.some((line) => line.includes(ERROR_TEXT)),
    }).toEqual({ ...SHOWN, topBarMcpButton: true, errorInConsole: true });
  });

  test("a home page that throws while rendering shows the message, 'Back to projects' and 'Reload' instead of a blank window", async () => {
    await openCrashed("home");
    expect(errorScreen()).toEqual(SHOWN);
  });

  test("the details start folded (message and stack not shown), unfolding 'Technical details' shows both and the copy button puts both on the clipboard", async () => {
    await openCrashed("orders-canvas");
    expect(errorScreen()).toEqual(SHOWN);
    expect({ messageShown: isShown(ERROR_TEXT), stackShown: isShown(STACK_FRAME) }).toEqual({ messageShown: false, stackShown: false });

    const toggle = all("summary, button").find((el) => /details/i.test(el.textContent ?? "") && !/copy/i.test(el.textContent ?? ""));
    await click(toggle, "the control labelled 'Technical details'");
    expect({ messageShown: isShown(ERROR_TEXT), stackShown: isShown(STACK_FRAME) }).toEqual({ messageShown: true, stackShown: true });

    let copied = "";
    Object.defineProperty(navigator.clipboard, "writeText", {
      configurable: true,
      value: async (text: string) => {
        copied = text;
      },
    });
    await click(button(/copy/i), "a button with 'Copy' in its label");
    await settle(() => copied !== "");
    expect({ copiedMessage: copied.includes(ERROR_TEXT), copiedStack: copied.includes(STACK_FRAME) }).toEqual({ copiedMessage: true, copiedStack: true });
  });

  test("after a project crash, 'Back to projects' lists 2 projects at '/' without reloading, and the healthy project opens from it", async () => {
    await openCrashed("orders-canvas");
    let reloads = 0;
    Object.defineProperty(window.location, "reload", { configurable: true, value: () => void reloads++ });

    await click(button("Back to projects"), "'Back to projects'");
    await settle(() => cards() === 2);
    expect({ path: location.pathname, projects: cards(), errorShown: errorScreen().message, reloads }).toEqual({ path: "/", projects: 2, errorShown: false, reloads: 0 });

    await click(all(`a.project-open[href="/projects/${BILLING.id}"]`)[0], "the healthy project");
    await settle(() => canvasText().includes("send-invoice"));
    expect({ healthyCanvas: canvasText().includes("send-invoice"), errorShown: errorScreen().message }).toEqual({ healthyCanvas: true, errorShown: false });
  });

  test("after a project crash, a browser navigation straight to another project clears the error screen and shows that canvas", async () => {
    await openCrashed("orders-canvas");
    expect(errorScreen()).toEqual(SHOWN);

    await browserGoesTo(`/projects/${BILLING.id}`);
    await settle(() => canvasText().includes("send-invoice"));
    expect({ healthyCanvas: canvasText().includes("send-invoice"), errorShown: errorScreen().message }).toEqual({ healthyCanvas: true, errorShown: false });
  });

  test("after a home crash, a route change to a project clears the error screen and shows its canvas", async () => {
    await openCrashed("home");
    expect(errorScreen()).toEqual(SHOWN);

    await browserGoesTo(`/projects/${BILLING.id}`);
    await settle(() => canvasText().includes("send-invoice"));
    expect({ healthyCanvas: canvasText().includes("send-invoice"), errorShown: errorScreen().message }).toEqual({ healthyCanvas: true, errorShown: false });
  });

  test("'Reload' on a crashed project calls window.location.reload() once and stays on the same route", async () => {
    await openCrashed("orders-canvas");
    let reloads = 0;
    Object.defineProperty(window.location, "reload", { configurable: true, value: () => void reloads++ });

    await click(button("Reload"), "'Reload'");
    expect({ reloads, path: location.pathname }).toEqual({ reloads: 1, path: `/projects/${ORDERS.id}` });
  });
});
