import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { ACCESS_API, emptyDiagram } from "@bifrost/shared";
import type { FakeProject } from "./fake-api";
import { mountApp, type MountedApp } from "./mount-app";

const PROJECT: FakeProject = { id: "5b7e0c1f-2a94-4d36-8f7b-c13d9e6a4f20", name: "Handoff shop", diagram: emptyDiagram("Handoff shop") };
const MESSAGE = "Couldn't download the handoff.";

type TicketMode = "work" | "fail" | "hold";

let app: MountedApp;
let ticketMode: TicketMode;
let held: ((mode: "work" | "fail") => void)[];
let downloads: number;
let warn: ReturnType<typeof spyOn>;
let anchorClick: ReturnType<typeof spyOn>;

beforeEach(async () => {
  ticketMode = "work";
  held = [];
  downloads = 0;
  warn = spyOn(console, "warn").mockImplementation(() => undefined);
  const NativeResponse = globalThis.Response;
  app = await mountApp({ path: `/projects/${PROJECT.id}`, projects: [PROJECT] });
  const answer = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    if (input !== ACCESS_API.ticket) return answer(input, init);
    const mode = ticketMode === "hold" ? await new Promise<"work" | "fail">((resolve) => held.push(resolve)) : ticketMode;
    return mode === "work" ? answer(input, init) : NativeResponse.json({ error: "boom" }, { status: 500 });
  }) as typeof fetch;
  // happy-dom shares this class between windows, so `afterEach` has to restore it.
  anchorClick = spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {
    downloads++;
  });
  await app.waitFor(() => find('[data-testid="command-palette-open"]') !== null, "the project");
});

afterEach(async () => {
  anchorClick.mockRestore();
  await app.unmount();
  warn.mockRestore();
});

const find = (selector: string): HTMLElement | null => app.container.querySelector<HTMLElement>(selector);
const copies = (): number => (document.body.textContent ?? "").split(MESSAGE).length - 1;
const card = (): HTMLElement | undefined =>
  [...app.container.querySelectorAll<HTMLElement>('[role="status"] [data-testid="notice"]')].find((el) => el.textContent?.includes(MESSAGE));

function button(name: "Retry" | "Dismiss"): HTMLButtonElement {
  const found = [...(card()?.querySelectorAll("button") ?? [])].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name);
  if (!found) throw new Error(`No ${name} button in the handoff message`);
  return found;
}

async function download(): Promise<void> {
  await app.perform(() => find('[data-testid="command-palette-open"]')?.click());
  const item = [...app.container.querySelectorAll<HTMLElement>(".cmdk-item")].find((el) => el.textContent?.includes("Download handoff .zip"));
  if (!item) throw new Error("No download command in the palette");
  await app.perform(() => item.click());
}

const settle = (): Promise<void> => app.perform(() => Bun.sleep(20));

describe("the handoff message", () => {
  test("stays as one announced copy when Retry fails, and Dismiss removes it", async () => {
    ticketMode = "fail";
    await download();
    await app.waitFor(() => copies() === 1, "the message");
    await app.perform(() => button("Retry").click());
    await settle();
    expect(copies()).toBe(1);
    expect(button("Retry").tabIndex).toBe(0);
    await app.perform(() => button("Dismiss").click());
    expect(copies()).toBe(0);
  });

  test("goes away when Retry starts the download", async () => {
    ticketMode = "fail";
    await download();
    await app.waitFor(() => copies() === 1, "the message");
    ticketMode = "work";
    await app.perform(() => button("Retry").click());
    await app.waitFor(() => copies() === 0, "the message to go");
    expect(downloads).toBe(1);
  });

  test("an older download that works late keeps the message of the newer failure", async () => {
    ticketMode = "hold";
    await download();
    await download();
    expect(held).toHaveLength(2);
    await app.perform(() => held[1]?.("fail"));
    await app.waitFor(() => copies() === 1, "the message");
    await app.perform(() => held[0]?.("work"));
    await app.waitFor(() => downloads === 1, "the older download");
    expect(copies()).toBe(1);
  });
});
