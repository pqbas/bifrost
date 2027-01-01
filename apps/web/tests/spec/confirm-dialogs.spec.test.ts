import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { API, API_TOKEN_HEADER, SERVICE_KEYS_API, type Diagram, type ServiceKeysResponse } from "@bifrost/shared";
import { edge, emptyWorkspace, node } from "../../../server/tests/fixtures.js";

const REPO = resolve(import.meta.dir, "../../../..");
const TIMEOUT = 60_000;
const HEIGHT = 1000;
const WAYS = ["cancel", "Escape", "backdrop"] as const;

let root = "";
let api = "";
let token = "";
let web = "";
let dev: ChildProcess | undefined;
let server: Bun.Subprocess | undefined;
let front: ReturnType<typeof Bun.serve> | undefined;
let view: InstanceType<typeof Bun.WebView> | undefined;

let removals = 0;
let projects = 0;
let onRemoval: () => Promise<Response | null> = async () => null;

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

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "bifrost-confirm-"));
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
      const { pathname, search } = new URL(req.url);
      const toApi = pathname.startsWith("/api/");
      const headers = new Headers(req.headers);
      for (const name of ["host", "origin", "referer", "accept-encoding"]) headers.delete(name);
      if (toApi) headers.set(API_TOKEN_HEADER, token);
      const body = req.method === "GET" || req.method === "HEAD" ? null : await req.arrayBuffer();
      if (toApi && req.method === "DELETE") {
        removals += 1;
        const answer = await onRemoval();
        if (answer) return answer;
      }
      return fetch(`${toApi ? api : vite}${pathname}${search}`, { method: req.method, headers, body, signal: req.signal });
    },
  });
  web = `http://127.0.0.1:${front.port}`;
  view = new Bun.WebView({ width: 1400, height: HEIGHT });
}, TIMEOUT);

afterAll(async () => {
  view?.close();
  await front?.stop(true);
  if (dev?.pid) process.kill(-dev.pid, "SIGKILL");
  server?.kill("SIGKILL");
  await server?.exited;
  await rm(root, { recursive: true, force: true });
});

const PAGE = `
  const dialog = () => [...document.querySelectorAll('[role="dialog"]')].find((d) => !d.querySelector("input")) ?? null;
  const name = (e) => (e.getAttribute("aria-label") || e.textContent || e.title || "").trim();
  const buttons = (scope) => [...(scope?.querySelectorAll("button") ?? [])];
  const removeButton = () => buttons(document).find((b) => !dialog()?.contains(b) && /^remove( key)?$/i.test(name(b)));
  const cancelButton = () => buttons(dialog()).find((b) => /^cancel$/i.test(name(b)));
  const confirmButton = () => buttons(dialog()).find((b) => /^(yes, )?(clear|remove)( diagram| key| all)?$/i.test(name(b)));
`;
const run = <T = unknown>(body: string) => view!.evaluate(`(() => { ${PAGE} ${body} })()`) as Promise<T>;

const dialogText = () => run<string | null>(`return dialog() ? dialog().textContent : null;`);
const onCanvas = () => run<{ blocks: number; wires: number }>(`return { blocks: document.querySelectorAll(".react-flow__node").length, wires: document.querySelectorAll(".react-flow__edge").length };`);
const pressConfirmIfEnabled = () => run(`const b = confirmButton(); if (b && !b.disabled) b.click();`);

async function press(button: "removeButton" | "cancelButton" | "confirmButton", what: string): Promise<void> {
  await until(what, () => run(`const b = ${button}(); if (!b || b.disabled) return false; b.click(); return true;`));
}

async function pressClearDiagram(): Promise<void> {
  await until("the 'Clear diagram' command of the Search palette", () =>
    run(`
      const command = [...document.querySelectorAll('button, [role="option"], [role="menuitem"]')].find((e) => /clear diagram/i.test(name(e)) && !dialog()?.contains(e));
      if (command) { command.click(); return true; }
      if (!document.querySelector('[role="dialog"] input, [role="listbox"]')) document.querySelector('[data-testid="command-palette-open"]')?.click();
      return false;`),
  );
}

interface Project {
  saved: () => Promise<{ blocks: number; wires: number }>;
  keySaved: () => Promise<boolean | undefined>;
}

async function openProjectWithoutNativeConfirm(): Promise<Project> {
  removals = 0;
  onRemoval = async () => null;
  const { id } = await call<{ id: string }>(API.projects, "POST", { name: `Chat ${++projects}` });
  await call(API.diagram(id), "PUT", {
    ...emptyWorkspace(),
    nodes: [
      { ...node("f", "lambda", "answer"), position: { x: 100, y: 100 } },
      { ...node("x", "externalService", "model"), properties: { kind: "externalService", service: "openai" }, position: { x: 420, y: 100 } },
    ],
    edges: [edge("f", "x")],
  });
  await call(SERVICE_KEYS_API.key(id, "x"), "PUT", { service: "openai", value: "sk-test-not-a-real-key" });
  await view!.navigate("about:blank");
  await view!.navigate(`${web}/projects/${id}`);
  await until("the two blocks and the wire on the canvas", async () => {
    const seen = await onCanvas();
    return seen.blocks === 2 && seen.wires === 1;
  }, 15_000);
  await run(`window.confirm = () => false;`);
  return {
    saved: async () => {
      const diagram = await call<Diagram>(API.diagram(id));
      return { blocks: diagram.nodes.length, wires: diagram.edges.length };
    },
    keySaved: async () => (await call<ServiceKeysResponse>(SERVICE_KEYS_API.list(id))).keys.find((k) => k.nodeId === "x")?.saved,
  };
}

async function openKeySection(): Promise<Project> {
  const project = await openProjectWithoutNativeConfirm();
  await until("the Remove button of the saved key", () =>
    run(`
      if (removeButton()) return true;
      const properties = document.querySelector('[data-testid="open-properties"]');
      if (properties) properties.click();
      else document.querySelector('.react-flow__node[data-id="x"]')?.click();
      return false;`),
  );
  return project;
}

async function closesBy(way: (typeof WAYS)[number]): Promise<boolean> {
  if (way === "cancel") await press("cancelButton", "the Cancel button of the dialog");
  else if (way === "Escape") await view!.press("Escape");
  else await view!.click(8, HEIGHT - 8);
  return until("the dialog to close", async () => (await dialogText()) === null, 2_000).then(
    () => true,
    () => false,
  );
}

describe("Clear diagram confirmation, with window.confirm returning false", () => {
  test("pressing 'Clear diagram' opens a role=dialog that asks about clearing the diagram, with 2 blocks and 1 wire unchanged while it is open", async () => {
    const project = await openProjectWithoutNativeConfirm();
    await pressClearDiagram();
    const asked = await until("a role=dialog after pressing 'Clear diagram'", dialogText);
    await Bun.sleep(800);
    expect({ asksToClearDiagram: /clear/i.test(asked) && /diagram/i.test(asked) && asked.includes("?"), text: asked, canvas: await onCanvas(), server: await project.saved() }).toEqual({
      asksToClearDiagram: true,
      text: expect.any(String),
      canvas: { blocks: 2, wires: 1 },
      server: { blocks: 2, wires: 1 },
    });
  }, TIMEOUT);

  test("confirming (button 'Clear' or 'Clear diagram') closes the dialog, leaves 0 blocks and 0 wires and the server saves the empty diagram", async () => {
    const project = await openProjectWithoutNativeConfirm();
    await pressClearDiagram();
    await press("confirmButton", "the confirm button of the dialog");
    await until("the server to save an empty diagram", async () => {
      const saved = await project.saved();
      return saved.blocks === 0 && saved.wires === 0;
    });
    expect({ dialog: await dialogText(), canvas: await onCanvas() }).toEqual({ dialog: null, canvas: { blocks: 0, wires: 0 } });
  }, TIMEOUT);

  test("'Cancel', Escape and a backdrop click each close the clear dialog (closed true) and keep 2 blocks and 1 wire", async () => {
    const project = await openProjectWithoutNativeConfirm();
    for (const way of WAYS) {
      await pressClearDiagram();
      await until(`a role=dialog before trying ${way}`, dialogText);
      expect({ way, closed: await closesBy(way) }).toEqual({ way, closed: true });
    }
    await Bun.sleep(800);
    expect({ canvas: await onCanvas(), server: await project.saved() }).toEqual({
      canvas: { blocks: 2, wires: 1 },
      server: { blocks: 2, wires: 1 },
    });
  }, TIMEOUT);
});

describe("Remove key confirmation, with window.confirm returning false", () => {
  test("pressing 'Remove' opens a role=dialog naming 'OpenAI' and saying it will be 'removed from this computer', with the key still saved and 0 removal requests", async () => {
    const project = await openKeySection();
    await press("removeButton", "the 'Remove' button");
    const asked = await until("a role=dialog after pressing 'Remove'", dialogText);
    await Bun.sleep(500);
    expect({ namesKey: asked.includes("OpenAI"), saysFromThisComputer: /removed from this computer/i.test(asked), text: asked, keySaved: await project.keySaved(), removals }).toEqual({
      namesKey: true,
      saysFromThisComputer: true,
      text: expect.any(String),
      keySaved: true,
      removals: 0,
    });
  }, TIMEOUT);

  test("confirming (button 'Remove' or 'Remove key') closes the dialog, the server has saved false and the Key section no longer offers 'Remove'", async () => {
    const project = await openKeySection();
    await press("removeButton", "the 'Remove' button");
    await press("confirmButton", "the confirm button of the dialog");
    await until("the server to drop the key", async () => (await project.keySaved()) === false);
    await until("the Key section to drop its Remove button", () => run(`return !removeButton();`));
    expect({ dialog: await dialogText(), removals }).toEqual({ dialog: null, removals: 1 });
  }, TIMEOUT);

  test("'Cancel', Escape and a backdrop click each close the remove-key dialog (closed true), keep the key saved and send 0 removal requests", async () => {
    const project = await openKeySection();
    for (const way of WAYS) {
      await press("removeButton", "the 'Remove' button");
      await until(`a role=dialog before trying ${way}`, dialogText);
      expect({ way, closed: await closesBy(way) }).toEqual({ way, closed: true });
    }
    await Bun.sleep(500);
    expect({ keySaved: await project.keySaved(), removals }).toEqual({ keySaved: true, removals: 0 });
  }, TIMEOUT);

  test("while a removal is in progress, confirming again or pressing 'Remove' again sends no second request (removals is 1)", async () => {
    const project = await openKeySection();
    let release = () => {};
    const held = new Promise<null>((done) => (release = () => done(null)));
    onRemoval = () => held;
    try {
      await press("removeButton", "the 'Remove' button");
      await press("confirmButton", "the confirm button of the dialog");
      await until("the removal request", async () => removals > 0);
      for (let attempt = 0; attempt < 2; attempt++) {
        await pressConfirmIfEnabled();
        await run(`if (!dialog()) removeButton()?.click();`);
        await Bun.sleep(300);
        await pressConfirmIfEnabled();
        await Bun.sleep(300);
      }
      expect({ removals }).toEqual({ removals: 1 });
    } finally {
      release();
    }
    await until("the server to drop the key", async () => (await project.keySaved()) === false);
    expect({ removals }).toEqual({ removals: 1 });
  }, TIMEOUT);

  test("when the server answers 500 to the removal, an error saying it couldn't be removed shows outside the dialog and the key still shows as saved ('Remove' still offered)", async () => {
    const project = await openKeySection();
    onRemoval = async () => Response.json({ error: "Could not remove the key (zz-remove-failed)." }, { status: 500 });
    const errorShown = () =>
      run<boolean>(`
        const page = document.body.cloneNode(true);
        page.querySelectorAll('[role="dialog"]').forEach((d) => d.remove());
        return /zz-remove-failed|(couldn.t|could not|failed to|unable to) (remove|delete)|(wasn.t|not) (removed|deleted)/i.test(page.textContent);`);
    const errorBefore = await errorShown();
    await press("removeButton", "the 'Remove' button");
    await press("confirmButton", "the confirm button of the dialog");
    await until("the removal request", async () => removals > 0);
    const errorAfter = await until("an error saying the key could not be removed", errorShown).catch(() => false);
    expect({ errorBefore, errorAfter, stillOffersRemove: await run(`return Boolean(removeButton());`), keySaved: await project.keySaved() }).toEqual({
      errorBefore: false,
      errorAfter: true,
      stillOffersRemove: true,
      keySaved: true,
    });
  }, TIMEOUT);
});
