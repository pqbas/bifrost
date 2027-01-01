import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { ToolsResponse } from "@bifrost/shared";
import type { Root } from "react-dom/client";

const NO_TOOLS: ToolsResponse = { ready: true, tools: [] };

let root: Root | null = null;
let realFetch: typeof fetch;

beforeAll(() => {
  GlobalRegistrator.register({ url: "http://127.0.0.1:47210/" });
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  realFetch = globalThis.fetch;
  globalThis.fetch = Object.assign(async () => Response.json(NO_TOOLS), { preconnect: () => undefined });
});

afterAll(async () => {
  globalThis.fetch = realFetch;
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  await GlobalRegistrator.unregister();
});

function find<T extends HTMLElement = HTMLElement>(testId: string): T {
  const element = document.querySelector<T>(`[data-testid="${testId}"]`);
  if (!element) throw new Error(`${testId} is not on screen`);
  return element;
}

const step = (): string | undefined => find("setup-guide").dataset.step;

async function click(testId: string): Promise<void> {
  const { act } = await import("react");
  await act(async () => find(testId).click());
}

async function pressReturn(target: HTMLElement, repeat = false): Promise<KeyboardEvent> {
  const { act } = await import("react");
  const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, repeat });
  target.focus();
  await act(async () => void target.dispatchEvent(event));
  return event;
}

beforeEach(async () => {
  localStorage.clear();
  const { act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { SetupGuide } = await import("../src/setup/SetupGuide");
  const { openSetupGuide } = await import("../src/setup/store");
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root?.render(<SetupGuide />));
  await act(async () => openSetupGuide());
  for (const cloud of ["setup-cloud-aws", "setup-cloud-gcp"]) {
    if (find<HTMLInputElement>(cloud).checked) await click(cloud);
  }
});

afterEach(async () => {
  const { act } = await import("react");
  await act(async () => root?.unmount());
  root = null;
  document.body.replaceChildren();
});

test("Return does nothing until a cloud is chosen", async () => {
  await pressReturn(find("setup-heading"));
  expect(step()).toBe("welcome");
});

test("Return on the heading continues to the tools", async () => {
  await click("setup-cloud-aws");
  await pressReturn(find("setup-heading"));
  expect(step()).toBe("tools");
  expect(find("setup-step-tools").getAttribute("aria-current")).toBe("step");
});

test("Return on a cloud checkbox continues to the tools", async () => {
  await click("setup-cloud-aws");
  await pressReturn(find("setup-cloud-aws"));
  expect(step()).toBe("tools");
});

test("holding Return doesn't continue", async () => {
  await click("setup-cloud-aws");
  await pressReturn(find("setup-heading"), true);
  expect(step()).toBe("welcome");
});

test("Return on a button is left to that button", async () => {
  await click("setup-cloud-aws");
  const event = await pressReturn(find("setup-skip"));
  expect(step()).toBe("welcome");
  expect(event.defaultPrevented).toBe(false);
});
