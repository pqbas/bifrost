import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { API, API_TOKEN_HEADER, SERVICE_KEYS_API, SYSTEM_API } from "@bifrost/shared";
import { edge, emptyWorkspace, node } from "../../../server/tests/fixtures.js";

const REPO = resolve(import.meta.dir, "../../../..");
const TIMEOUT = 60_000;

let root = "";
let api = "";
let token = "";
let web = "";
let dev: ChildProcess | undefined;
let server: Bun.Subprocess | undefined;
let front: ReturnType<typeof Bun.serve> | undefined;
let view: InstanceType<typeof Bun.WebView> | undefined;

/** What the fake tools check answers, for `?clouds=`, for no parameter and for each project. */
let onTools: (params: URLSearchParams) => Response | Promise<Response>;
let blockStorage = false;
let projects = 0;

function toolsBody(gone: string[] = []) {
  const tools = ["terraform", "aws", "gh"].concat(gone.includes("gcloud") ? ["gcloud"] : []).map((id) => {
    const found = !gone.includes(id);
    return {
      id,
      label: `Fake ${id}`,
      found,
      path: found ? `/opt/bin/${id}` : null,
      version: found ? `${id} 9.9.9` : null,
      required: id !== "gh",
      purpose: `Why ${id}.`,
      install: [{ kind: "install", note: null, command: `brew install fake-${id}` }],
      installUrl: "https://example.com/install",
    };
  });
  return { tools, ready: tools.every((t) => t.found || !t.required) };
}
const tools = (gone: string[] = []) => Response.json(toolsBody(gone));
const never = () => new Promise<Response>(() => {});

async function until<T>(what: string, attempt: () => Promise<T | null | undefined | false>, ms = 5_000): Promise<T> {
  const deadline = Date.now() + ms;
  let last: unknown;
  while (Date.now() < deadline) {
    const value = await attempt().catch((error: unknown) => {
      last = error;
      return null;
    });
    if (value) return value;
    await Bun.sleep(30);
  }
  throw new Error(`timed out waiting for ${what}${last ? `: ${String(last)}` : ""}`);
}

async function freePort(): Promise<number> {
  const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  const port = probe.port!;
  await probe.stop(true);
  return port;
}

async function call<T = unknown>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(`${api}${path}`, {
    method,
    headers: { [API_TOKEN_HEADER]: token, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text}`);
  return (text ? JSON.parse(text) : null) as T;
}

/** Runs before the app: collects errors and, when asked, makes any use of `localStorage` throw. */
const preamble = () => `<script>
  window.__errors = [];
  addEventListener("error", (e) => window.__errors.push(String(e.message)));
  addEventListener("unhandledrejection", (e) => window.__errors.push(String(e.reason)));
  const log = console.error; console.error = (...a) => { window.__errors.push(a.map(String).join(" ")); log(...a); };
  ${blockStorage ? `Object.defineProperty(window, "localStorage", { configurable: true, get() { throw new DOMException("storage is blocked", "SecurityError"); } });` : ""}
</script>`;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "bifrost-dialogs-"));
  const apiPort = await freePort();
  const vitePort = await freePort();
  api = `http://127.0.0.1:${apiPort}`;
  const vite = `http://127.0.0.1:${vitePort}`;
  const env = {
    PATH: process.env.PATH ?? "",
    HOME: root,
    BIFROST_PORT: String(apiPort),
    BIFROST_URL: api,
    BIFROST_PROJECTS_DIR: join(root, "projects"),
    BIFROST_DATA_DIR: join(root, "data"),
    BIFROST_APP_SUPPORT_DIR: join(root, "support"),
    BIFROST_TOKEN_FILE: join(root, "api.token"),
    BIFROST_SIMULATED_GITHUB: "1",
    BIFROST_SIMULATED_GITHUB_DIR: join(root, "github"),
    BIFROST_SIMULATED_CLOUD: "1",
    BIFROST_SIMULATED_CLOUD_FILE: join(root, "cloud.json"),
  };
  server = Bun.spawn([process.execPath, join(REPO, "apps/server/src/main.ts")], { cwd: root, env, stdout: "ignore", stderr: "inherit" });
  dev = spawn(process.execPath, ["run", "dev", "--host", "127.0.0.1", "--port", String(vitePort), "--strictPort"], { cwd: join(REPO, "apps/web"), env: { ...env, HOME: process.env.HOME ?? root }, stdio: "ignore", detached: true });
  await until("the API", async () => {
    token = (await Bun.file(env.BIFROST_TOKEN_FILE).text()).trim();
    return token && (await fetch(`${api}${API.health}`, { headers: { [API_TOKEN_HEADER]: token } })).ok;
  }, 20_000);
  await until("the web", async () => (await fetch(`${vite}/`)).ok, 20_000);
  front = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    idleTimeout: 0,
    async fetch(req) {
      const { pathname, search, searchParams } = new URL(req.url);
      if (pathname === SYSTEM_API.tools) return onTools(searchParams);
      const toApi = pathname.startsWith("/api/");
      const headers = new Headers(req.headers);
      for (const name of ["host", "origin", "referer", "accept-encoding", "if-none-match", "if-modified-since"]) headers.delete(name);
      if (toApi) headers.set(API_TOKEN_HEADER, token);
      const body = req.method === "GET" || req.method === "HEAD" ? null : await req.arrayBuffer();
      const res = await fetch(`${toApi ? api : vite}${pathname}${search}`, { method: req.method, headers, body, signal: req.signal });
      if (toApi || !res.headers.get("content-type")?.includes("text/html")) return res;
      const html = (await res.text()).replace("<head>", () => `<head>${preamble()}`);
      return new Response(html, { headers: { "content-type": "text/html", "cache-control": "no-store" } });
    },
  });
  web = `http://127.0.0.1:${front.port}`;
  view = new Bun.WebView({ width: 1400, height: 1000 });
}, TIMEOUT);

afterAll(async () => {
  view?.close();
  await front?.stop(true);
  if (dev?.pid) process.kill(-dev.pid, "SIGKILL");
  server?.kill("SIGKILL");
  await server?.exited;
  await rm(root, { recursive: true, force: true });
});

beforeEach(() => {
  onTools = () => tools();
  blockStorage = false;
});

const PAGE = `
  const q = (id) => document.querySelector('[data-testid="' + id + '"]');
  const text = (e) => e?.textContent?.trim() ?? null;
  const step = () => q("setup-guide")?.getAttribute("data-step") ?? q("setup-guide")?.querySelector("[data-step]")?.getAttribute("data-step") ?? null;
  const dialog = () => [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], dialog[open]')].at(-1) ?? null;
  const focusables = () => [...(dialog()?.querySelectorAll('a[href], button, input, select, textarea, [tabindex]') ?? [])].filter((e) => !e.disabled && e.tabIndex >= 0);
  const where = () => { const a = document.activeElement; return !a || a === document.body ? "nothing" : a.getAttribute("data-testid") || a.getAttribute("aria-label") || text(a) || a.tagName; };
  const missingDialog = () => /missing tools/i.test(document.body.textContent);
  const removeKey = () => [...document.querySelectorAll("button")].find((b) => !dialog()?.contains(b) && /^remove( key)?$/i.test(text(b)));
  const options = () => document.querySelectorAll('[role="option"], [cmdk-item]').length;
  const blocks = () => document.querySelectorAll(".react-flow__node").length;
  const selected = () => [...document.querySelectorAll(".react-flow__node.selected")].map((n) => n.getAttribute("data-id"));
`;
const run = <T = unknown>(body: string) => view!.evaluate(`(() => { ${PAGE} ${body} })()`) as Promise<T>;
const read = <T = unknown>(code: string) => run<T>(`return (${code});`);
const wait = (what: string, code: string, ms = 5_000) => until(what, () => read(`!!(${code})`), ms);
const settle = () => Bun.sleep(600);

/** Focuses and clicks, because WebKit doesn't focus a button on a click made by a script. */
async function activate(code: string, what = code): Promise<void> {
  await until(what, () => run(`const e = ${code}; if (!e || e.disabled) return false; e.focus(); e.click(); return true;`));
}
const click = (id: string) => activate(`q(${JSON.stringify(id)})`, id);

async function load(path = "/"): Promise<void> {
  await view!.navigate("about:blank");
  await view!.navigate(`${web}${path}`);
  await wait("the app", `document.querySelector(".app")`, 15_000);
}

/** Loads `path` with `guide` as the only stored value. `null` is a fresh install. */
async function launch(path: string, guide: { complete: boolean } | null): Promise<void> {
  await view!.navigate("about:blank");
  await view!.navigate(`${web}/favicon-none`);
  await run(`localStorage.clear(); sessionStorage.clear();`);
  if (guide) await run(`localStorage.setItem("bifrost.setupGuide", JSON.stringify({ clouds: ["aws"], step: "welcome", ...${JSON.stringify(guide)} }));`);
  await load(path);
}

/** A project with a function wired to an OpenAI service whose key is saved. */
async function newProject(): Promise<string> {
  const { id } = await call<{ id: string }>(API.projects, "POST", { name: `Dialogs ${++projects}` });
  await call(API.diagram(id), "PUT", {
    ...emptyWorkspace(),
    nodes: [
      { ...node("f", "lambda", "answer"), position: { x: 100, y: 100 } },
      { ...node("x", "externalService", "model"), properties: { kind: "externalService", service: "openai" }, position: { x: 420, y: 100 } },
    ],
    edges: [edge("f", "x")],
  });
  await call(SERVICE_KEYS_API.key(id, "x"), "PUT", { service: "openai", value: "sk-test-not-a-real-key" });
  return id;
}

async function showKeySection(): Promise<void> {
  await until("the Remove button of the saved key", () =>
    run(`
      if (removeKey()) return true;
      const properties = q("open-properties");
      if (properties) properties.click();
      else document.querySelector('.react-flow__node[data-id="x"]')?.click();
      return false;`),
  );
}

async function toTools(): Promise<void> {
  await wait("the guide at welcome", `step() === "welcome"`);
  if (!(await read(`q("setup-cloud-aws").checked`))) await click("setup-cloud-aws");
  await click("setup-continue");
  await wait("the guide at tools", `step() === "tools"`);
}

/** Tab from the last control, Shift+Tab from the first, and a round of Tabs that must stay inside. */
async function tabbing() {
  await run(`focusables().at(-1).focus();`);
  const cancelledOnLast = await dispatchTabAndReportCancelled();
  const tabOnLast = cancelledOnLast && (await read<boolean>(`document.activeElement === focusables()[0]`));
  await run(`focusables()[0].focus();`);
  await view!.press("Tab", { modifiers: ["Shift"] });
  const shiftTabOnFirst = await read<boolean>(`document.activeElement === focusables().at(-1)`);
  const focusLeftDialogTo: string[] = [];
  for (let i = 0; i < 8; i++) {
    if (!(await dispatchTabAndReportCancelled())) focusLeftDialogTo.push("native Tab not cancelled");
    if (!(await read(`dialog()?.contains(document.activeElement)`))) focusLeftDialogTo.push(await read<string>("where()"));
  }
  return { tabOnLast, shiftTabOnFirst, focusLeftDialogTo };
}

// `view.press` sends no keydown for Backspace or Delete and gives every letter the code "KeyA",
// so the shortcuts of the app are sent as DOM events to whatever has the focus.
async function shortcut(key: string, code: string, modifiers: { metaKey?: boolean; ctrlKey?: boolean } = {}): Promise<void> {
  const init = JSON.stringify({ key, code, ...modifiers, bubbles: true, cancelable: true });
  await run(`window.__target = document.activeElement ?? document.body; window.__target.dispatchEvent(new KeyboardEvent("keydown", ${init}));`);
  // The canvas only sees a key that stays down for a render.
  await Bun.sleep(80);
  await run(`window.__target.dispatchEvent(new KeyboardEvent("keyup", ${init}));`);
  await Bun.sleep(80);
}

async function dispatchTabAndReportCancelled(): Promise<boolean> {
  const init = JSON.stringify({ key: "Tab", code: "Tab", bubbles: true, cancelable: true });
  const cancelled = await run<boolean>(`const e = new KeyboardEvent("keydown", ${init}); (document.activeElement ?? document.body).dispatchEvent(e); return e.defaultPrevented;`);
  await run(`(document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keyup", ${init}));`);
  return cancelled;
}

/** What the app shortcuts changed under the open dialog. */
async function pressShortcuts() {
  for (const modifier of [{ metaKey: true }, { ctrlKey: true }]) {
    await shortcut("k", "KeyK", modifier);
    await shortcut("z", "KeyZ", modifier);
  }
  await shortcut("Backspace", "Backspace");
  await shortcut("Delete", "Delete");
  await settle();
  return read<{ paletteOptions: number; blocks: number; dialogOpen: boolean }>(`{ paletteOptions: options(), blocks: blocks(), dialogOpen: !!dialog() }`);
}

describe("dialogs and setup guide robustness", () => {
  test("Tab on the last control goes to the first, Shift+Tab on the first goes to the last and no Tab press leaves the dialog, in the setup guide and in the delete-project dialog", async () => {
    await newProject();
    await launch("/", null);
    await wait("the guide", `step() === "welcome"`);
    await click("setup-cloud-aws");
    const guide = await tabbing();
    await click("setup-skip");
    await click("delete-project");
    await wait("the delete dialog", `q("delete-project-confirm")`);
    const deleteDialog = await tabbing();
    const inside = { tabOnLast: true, shiftTabOnFirst: true, focusLeftDialogTo: [] };
    expect({ guide, deleteDialog }).toEqual({ guide: inside, deleteDialog: inside });
  }, TIMEOUT);

  test("under the guide or the remove-key dialog over a project, palette, undo and delete shortcuts do nothing (0 options, 1 block) and Escape closes only the dialog, keeping block 'x' selected", async () => {
    const id = await newProject();
    await launch(`/projects/${id}`, { complete: true });
    await wait("the canvas", `blocks() === 2`, 15_000);
    await activate(`document.querySelector('.react-flow__node[data-id="f"]')`);
    await shortcut("Backspace", "Backspace");
    await wait("block f to be deleted", `blocks() === 1`);

    await click("setup-guide-open");
    await wait("the guide", `step() === "welcome"`);
    const underGuide = await pressShortcuts();
    await view!.press("Escape");
    await wait("the guide to close", `!q("setup-guide")`);

    await showKeySection();
    const selectedBefore = await read<string[]>("selected()");
    await activate("removeKey()");
    await wait("the confirm dialog", `dialog()`);
    const underDialog = await pressShortcuts();
    await view!.press("Escape");
    await settle();
    const afterEscape = await read(`{ dialogOpen: !!dialog(), selected: selected(), keySection: !!removeKey(), blocks: blocks() }`);

    // With no dialog the same events do work, so the quiet above comes from the dialog.
    await shortcut("z", "KeyZ", { metaKey: true });
    if ((await read("blocks()")) === 1) await shortcut("z", "KeyZ", { ctrlKey: true });
    await shortcut("k", "KeyK", { metaKey: true });
    if (!(await read("options()"))) await shortcut("k", "KeyK", { ctrlKey: true });
    const withoutDialog = await read(`{ undoRestoredBlocks: blocks(), paletteOpens: options() > 0 }`);

    const untouched = { paletteOptions: 0, blocks: 1, dialogOpen: true };
    expect({ underGuide, underDialog, selectedBefore, afterEscape, withoutDialog }).toEqual({
      underGuide: untouched,
      underDialog: untouched,
      selectedBefore: ["x"],
      afterEscape: { dialogOpen: false, selected: ["x"], keySection: true, blocks: 1 },
      withoutDialog: { undoRestoredBlocks: 2, paletteOpens: true },
    });
  }, TIMEOUT);

  test("on close, focus returns to the opener of a dialog, to 'setup-guide-open' for the guide however opened, and into the project's missing-tools dialog when that appears", async () => {
    const id = await newProject();
    const focus: Record<string, unknown> = {};
    const closeGuide = async (name: string) => {
      await wait(`the guide (${name})`, `step()`);
      await view!.press("Escape");
      await wait("the guide to close", `!q("setup-guide")`);
      await settle();
      focus[name] = await read("where()");
    };

    await launch("/", null);
    await closeGuide("openedByItself");
    await click("setup-guide-open");
    await closeGuide("fromTopBar");
    await click("command-palette-open");
    await activate(`[...document.querySelectorAll('[role="option"], [cmdk-item]')].find((o) => /setup guide/i.test(o.textContent))`, "the palette command");
    await closeGuide("fromPalette");

    await click("delete-project");
    await wait("the delete dialog", `q("delete-project-confirm")`);
    await view!.press("Escape");
    await settle();
    focus.afterDeleteDialog = await read(`document.activeElement?.getAttribute("data-testid") ?? where()`);

    let release = () => {};
    const held = new Promise<void>((done) => (release = done));
    onTools = async (params) => {
      if (!params.has("project")) return tools();
      await held;
      return tools(["terraform"]);
    };
    await launch(`/projects/${id}`, { complete: true });
    await click("setup-guide-open");
    await wait("the guide", `step()`);
    release();
    await settle();
    await view!.press("Escape");
    await wait("the missing-tools dialog", `!q("setup-guide") && missingDialog()`);
    await settle();
    focus.insideProjectDialog = await read(`!!dialog()?.contains(document.activeElement)`);

    expect(focus).toEqual({
      openedByItself: "setup-guide-open",
      fromTopBar: "setup-guide-open",
      fromPalette: "setup-guide-open",
      afterDeleteDialog: "delete-project",
      insideProjectDialog: true,
    });
  }, TIMEOUT);

  test("browser Back with the guide open after every tool was found closes it with complete false, it stays closed on the home screen, and a reload opens it again", async () => {
    const id = await newProject();
    await launch(`/projects/${id}`, null);
    await click("back-home");
    await toTools();
    await wait("the tool rows", `q("setup-tool-terraform")`);
    await run(`history.back();`);
    await wait("the project", `location.pathname !== "/"`);
    await settle();
    const afterBack = await read(`{ guide: step(), complete: JSON.parse(localStorage.getItem("bifrost.setupGuide")).complete, focusOnSetupButton: where() === "setup-guide-open" }`);
    await click("back-home");
    await settle();
    const homeAgain = await read("step()");
    await load("/");
    await settle();
    const afterReload = await read("step()");
    expect({ afterBack, homeAgain, afterReload }).toEqual({
      afterBack: { guide: null, complete: false, focusOnSetupButton: false },
      homeAgain: null,
      afterReload: "tools",
    });
  }, TIMEOUT);

  test("after a copy, 'setup-copy-status' (role status) says 'Copied', or \"Couldn't copy\" when the clipboard refuses, and is empty once the button says 'Copy' again", async () => {
    onTools = () => tools(["terraform"]);
    await launch("/", null);
    await toTools();
    const press = async (writeText: string) => {
      await wait("the copy button", `q("setup-tool-copy")`);
      await run(`Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: ${writeText} } }); q("setup-tool-copy").click();`);
      await wait("the button to change", `text(q("setup-tool-copy")) !== "Copy"`);
      const during = await read(`q("setup-copy-status")?.textContent ?? null`);
      await wait("the button to say Copy", `text(q("setup-tool-copy")) === "Copy"`);
      const after = await read(`q("setup-copy-status")?.textContent ?? null`);
      return { during, after };
    };
    const ok = await press(`async () => {}`);
    const refused = await press(`async () => { throw new Error("refused"); }`);
    const role = await read(`q("setup-copy-status")?.getAttribute("role") ?? null`);
    expect({ ok, refused, role }).toEqual({ ok: { during: "Copied", after: "" }, refused: { during: "Couldn't copy", after: "" }, role: "status" });
  }, TIMEOUT);

  test("a 200 tools answer that isn't JSON, lacks a tool field or has a wrong type shows the notice with 'Try again' and no rows, and a valid retry shows the tools", async () => {
    const missingField = toolsBody();
    delete (missingField.tools[0] as { install?: unknown }).install;
    const wrongType = toolsBody();
    (wrongType.tools[0] as { found: unknown }).found = "yes";
    const bodies = { notJson: "<html>oops</html>", missingField: JSON.stringify(missingField), wrongType: JSON.stringify(wrongType) };
    const seen: Record<string, unknown> = {};
    const look = () =>
      read(`{ notice: !!q("setup-check-error"), retry: [...(q("setup-check-error")?.querySelectorAll("button") ?? [])].some((b) => text(b) === "Try again"), row: !!q("setup-tool-terraform"), guide: step() }`);
    for (const [name, body] of Object.entries(bodies)) {
      onTools = () => new Response(body, { headers: { "content-type": "application/json" } });
      await launch("/", null);
      await toTools();
      await wait("an answer on screen", `q("setup-check-error") || q("setup-tool-terraform") || !q("setup-guide")`).catch(() => {});
      await settle();
      seen[name] = await look();
    }
    onTools = () => tools();
    await run(`[...(q("setup-check-error")?.querySelectorAll("button") ?? [])].find((b) => text(b) === "Try again")?.click();`);
    await wait("the rows", `q("setup-tool-terraform")`).catch(() => {});
    seen.retried = await look();
    const failed = { notice: true, retry: true, row: false, guide: "tools" };
    expect(seen).toEqual({ notJson: failed, missingField: failed, wrongType: failed, retried: { notice: false, retry: false, row: true, guide: "tools" } });
  }, TIMEOUT);

  test("with localStorage throwing, the app loads, the guide finishes, a project opens and its missing-tools dialog stays dismissed on the next visit, with no errors", async () => {
    const id = await newProject();
    onTools = (params) => (params.has("project") ? tools(["terraform"]) : tools());
    blockStorage = true;
    const seen = { loads: false, guideFinished: false, projectOpens: false, dialogShown: false, dialogShownAgain: true as boolean, errors: [] as string[] };
    await view!.navigate("about:blank");
    await view!.navigate(`${web}/`);
    const reached = (what: string, code: string) => wait(what, code).then(() => true, () => false);
    seen.loads = await reached("the app", `document.querySelector(".app") && step() === "welcome"`);
    if (seen.loads) {
      await toTools();
      await wait("the tool rows", `q("setup-tool-terraform")`);
      await click("setup-continue");
      await click("setup-finish");
      seen.guideFinished = await reached("the guide to close", `!q("setup-guide")`);
      const link = `document.querySelector('a.project-open[href="/projects/${id}"]')`;
      await activate(link);
      seen.projectOpens = await reached("the canvas", `blocks() === 2`);
      seen.dialogShown = await reached("the missing-tools dialog", `missingDialog()`);
      await view!.press("Escape");
      await wait("the dialog to close", `!missingDialog()`);
      await click("back-home");
      await activate(link);
      await wait("the canvas again", `blocks() === 2`);
      await settle();
      seen.dialogShownAgain = await read<boolean>("missingDialog()");
    }
    seen.errors = await read<string[]>("window.__errors");
    expect(seen).toEqual({ loads: true, guideFinished: true, projectOpens: true, dialogShown: true, dialogShownAgain: false, errors: [] });
  }, TIMEOUT);

  test("after a project's missing gcloud or failed check, the home screen and another project show neither (false) while their own check is still running", async () => {
    const needy = await newProject();
    const other = await newProject();
    const link = (id: string) => `document.querySelector('a.project-open[href="/projects/${id}"]')`;
    const leftovers = () => read(`{ requirement: /fake gcloud|fake-gcloud/i.test(document.body.textContent), failure: /couldn.t check[^.]*tools/i.test(document.body.textContent) }`);
    const visit = async (answer: () => Response, appeared: string, then = async () => {}) => {
      onTools = (params) => (params.get("project") === needy ? answer() : never());
      await launch("/", { complete: true });
      await activate(link(needy));
      await wait("the project's own notice", appeared);
      await then();
      await run(`history.back();`);
      await wait("the home screen", link(other));
      await settle();
      const home = await leftovers();
      await activate(link(other));
      await wait("the other project", `location.pathname === "/projects/${other}"`);
      await settle();
      return { home, otherProject: await leftovers() };
    };
    const ownMissing = `missingDialog() && /fake.gcloud/i.test(document.body.textContent)`;
    const missing = await visit(() => tools(["gcloud"]), ownMissing);
    let fail = false;
    const failed = await visit(
      () => (fail ? Response.json({ error: "boom" }, { status: 500 }) : tools(["gcloud"])),
      ownMissing,
      async () => {
        fail = true;
        await activate(`[...dialog().querySelectorAll("button")].find((b) => text(b) === "Check again")`, "Check again");
        await wait("the failure notice", `/couldn.t check[^.]*tools/i.test(dialog()?.textContent)`);
      },
    );
    const clean = { requirement: false, failure: false };
    expect({ missing, failed }).toEqual({ missing: { home: clean, otherProject: clean }, failed: { home: clean, otherProject: clean } });
  }, TIMEOUT);
});
