import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { API, API_TOKEN_HEADER, type Diagram } from "@bifrost/shared";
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
let projects = 0;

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

const ERROR_COLLECTOR = `<script>
  window.__errors = [];
  addEventListener("error", (e) => window.__errors.push(String(e.message)));
  addEventListener("unhandledrejection", (e) => window.__errors.push(String(e.reason)));
  const log = console.error; console.error = (...a) => { window.__errors.push(a.map(String).join(" ")); log(...a); };
</script>`;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "bifrost-undo-"));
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
      for (const name of ["host", "origin", "referer", "accept-encoding", "if-none-match", "if-modified-since"]) headers.delete(name);
      if (toApi) headers.set(API_TOKEN_HEADER, token);
      const body = req.method === "GET" || req.method === "HEAD" ? null : await req.arrayBuffer();
      const res = await fetch(`${toApi ? api : vite}${pathname}${search}`, { method: req.method, headers, body, signal: req.signal });
      if (toApi || !res.headers.get("content-type")?.includes("text/html")) return res;
      const html = (await res.text()).replace("<head>", () => `<head>${ERROR_COLLECTOR}`);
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

const PAGE = `
  const q = (id) => document.querySelector('[data-testid="' + id + '"]');
  const node = (id) => document.querySelector('.react-flow__node[data-id="' + id + '"]');
  const field = (value) => [...document.querySelectorAll("input")].find((i) => i.value === value);
`;
const run = <T = unknown>(body: string) => view!.evaluate(`(() => { ${PAGE} ${body} })()`) as Promise<T>;
const wait = (what: string, code: string, ms = 5_000) => until(what, () => run<boolean>(`return !!(${code});`), ms);

const errors = () => run<string[]>(`return window.__errors;`);
const blockCount = () => run<number>(`return document.querySelectorAll(".react-flow__node").length;`);

async function newProject(): Promise<{ id: string }> {
  const { id } = await call<{ id: string }>(API.projects, "POST", { name: `Undo ${++projects}` });
  await call(API.diagram(id), "PUT", {
    ...emptyWorkspace(),
    nodes: [
      { ...node("f", "lambda", "answer"), properties: { kind: "lambda", timeoutSeconds: 45 }, position: { x: 100, y: 100 } },
      { ...node("s", "sqs", "jobs"), position: { x: 420, y: 100 } },
    ],
    edges: [edge("f", "s")],
  });
  return { id };
}

async function open(id: string, blocks = 2): Promise<void> {
  await view!.navigate("about:blank");
  await view!.navigate(`${web}/favicon-none`);
  await run(`localStorage.setItem("bifrost.setupGuide", JSON.stringify({ clouds: ["aws"], step: "welcome", complete: true }));`);
  await view!.navigate(`${web}/projects/${id}`);
  await wait("the blocks on the canvas", `document.querySelectorAll(".react-flow__node").length === ${blocks}`, 15_000);
}

async function saved(id: string) {
  const diagram = await call<Diagram>(API.diagram(id));
  const label = (nodeId: string) => diagram.nodes.find((n) => n.id === nodeId)?.name;
  return {
    blocks: diagram.nodes
      .map((n) => {
        const timeout = (n.properties as { timeoutSeconds?: number } | undefined)?.timeoutSeconds;
        return `${n.kind} ${n.name} at ${Math.round(n.position.x)},${Math.round(n.position.y)}${timeout === 45 ? " timeout 45" : ""}`;
      })
      .sort(),
    wires: diagram.edges.map((e) => `${label(e.source)}->${label(e.target)}`).sort(),
  };
}
type Saved = Awaited<ReturnType<typeof saved>>;

async function expectSaved(id: string, step: string, expected: Saved): Promise<void> {
  const want = JSON.stringify(expected);
  await until(step, async () => JSON.stringify(await saved(id)) === want).catch(() => {});
  expect({ step, saved: await saved(id) }).toEqual({ step, saved: expected });
}

const savedAfter = (id: string, what: string, before: Saved) =>
  until(what, async () => {
    const now = await saved(id);
    return JSON.stringify(now) !== JSON.stringify(before) && now;
  });

async function key(name: string, code: string, modifiers: { metaKey?: boolean; ctrlKey?: boolean } = {}): Promise<boolean> {
  const init = JSON.stringify({ key: name, code, ...modifiers, bubbles: true, cancelable: true });
  const cancelled = await run<boolean>(`window.__target = document.activeElement ?? document.body; const e = new KeyboardEvent("keydown", ${init}); window.__target.dispatchEvent(e); return e.defaultPrevented;`);
  await Bun.sleep(80);
  await run(`window.__target.dispatchEvent(new KeyboardEvent("keyup", ${init}));`);
  await Bun.sleep(80);
  return cancelled;
}
const cmdZ = () => key("z", "KeyZ", { metaKey: true });
const ctrlZ = () => key("z", "KeyZ", { ctrlKey: true });

async function deleteBlock(id: string): Promise<void> {
  await until(`block ${id}`, () => run(`const e = node("${id}"); if (!e) return false; e.focus(); e.click(); return true;`));
  await key("Backspace", "Backspace");
  await wait(`block ${id} to be deleted`, `!node("${id}")`);
}

async function showNameField(id: string, name: string): Promise<void> {
  await until(`the name field of '${name}'`, () =>
    run(`
      if (field("${name}")) return true;
      if (q("open-properties")) q("open-properties").click();
      else node("${id}")?.click();
      return false;`),
  );
}

async function rename(id: string, from: string, to: string): Promise<void> {
  await showNameField(id, from);
  await run(`
    const input = field("${from}");
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "${to}");
    input.dispatchEvent(new Event("input", { bubbles: true }));`);
  await Bun.sleep(80);
  await run(`document.activeElement?.blur();`);
}

async function dragBlock(id: string, pauseHalfwayMs = 0): Promise<void> {
  const at = await run<{ x: number; y: number }>(`const r = node("${id}").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 };`);
  const mouse = async (type: string, dy: number) => {
    const target = type === "mousedown" ? `node("${id}")` : "document.body";
    await run(`${target}.dispatchEvent(new MouseEvent("${type}", { bubbles: true, cancelable: true, view: window, button: 0, buttons: ${type === "mouseup" ? 0 : 1}, clientX: ${at.x}, clientY: ${at.y + dy} }));`);
    await Bun.sleep(50);
  };
  await mouse("mousedown", 0);
  await mouse("mousemove", 40);
  await mouse("mousemove", 80);
  await Bun.sleep(pauseHalfwayMs);
  await mouse("mousemove", 120);
  await mouse("mousemove", 160);
  await mouse("mouseup", 160);
}

async function addLambdaFromSidebar(): Promise<void> {
  const before = await blockCount();
  await until("the Lambda item of the Blocks sidebar", () =>
    run(`if (document.querySelector('button[data-kind="lambda"]')) return true; q("blocks-toggle")?.click(); return false;`),
  );
  const pointer = async (type: string, target: string, x: string, y: string) => {
    await run(`
      const item = document.querySelector('button[data-kind="lambda"]');
      const from = item.getBoundingClientRect();
      const pane = document.querySelector(".react-flow__pane").getBoundingClientRect();
      ${target}.dispatchEvent(new PointerEvent("${type}", { bubbles: true, cancelable: true, composed: true, view: window, pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, buttons: ${type === "pointerup" ? 0 : 1}, clientX: ${x}, clientY: ${y} }));`);
    await Bun.sleep(50);
  };
  const x = "pane.x + pane.width / 2";
  const y = "pane.y + pane.height * 0.7";
  await pointer("pointerdown", "item", "from.x + 5", "from.y + 5");
  await pointer("pointermove", "item", "from.x + 60", "from.y + 60");
  await pointer("pointermove", "item", x, y);
  await pointer("pointerup", `document.querySelector(".react-flow__pane")`, x, y);
  await wait("the added block", `document.querySelectorAll(".react-flow__node").length === ${before + 1}`);
}

async function clearDiagram(): Promise<void> {
  await until("the 'Clear diagram' command", () =>
    run(`
      const command = [...document.querySelectorAll('button, [role="option"], [role="menuitem"]')].find((e) => /clear diagram/i.test(e.textContent) && !e.closest('[role="alertdialog"]'));
      if (command) { command.click(); return true; }
      q("command-palette-open")?.click();
      return false;`),
  );
  await until("the confirm button of the clear dialog", () =>
    run(`
      if (!document.querySelector(".react-flow__node")) return true;
      const b = [...document.querySelectorAll('[role="dialog"] button, [role="alertdialog"] button')].find((e) => /^(yes, )?clear( diagram| all)?$/i.test(e.textContent.trim()));
      b?.click();
      return false;`),
  );
}

describe("undo the last change of the diagram with Cmd/Ctrl+Z", () => {
  test("deleting the wired block 'answer' and pressing Cmd+Z saves it again with its 45 s timeout and its wire, and a reload shows 2 blocks and 1 wire", async () => {
    const { id } = await newProject();
    await open(id);
    const original = await saved(id);
    await deleteBlock("f");
    await expectSaved(id, "after the delete", { blocks: ["sqs jobs at 420,100"], wires: [] });
    await cmdZ();
    await expectSaved(id, "after Cmd+Z", original);
    await open(id);
    await wait("the wire after the reload", `document.querySelectorAll(".react-flow__edge").length === 1`);
    expect({ blocks: await blockCount(), saved: await saved(id) }).toEqual({ blocks: 2, saved: original });
  }, TIMEOUT);

  test("after a rename, a move, an added block and 'Clear diagram', each Ctrl+Z reverts one of them, newest first, and a fifth press changes nothing", async () => {
    const { id } = await newProject();
    await open(id);
    const states: Saved[] = [await saved(id)];
    const recordSave = async (what: string) => {
      states.push(await savedAfter(id, `the save after ${what}`, states.at(-1)!));
      await Bun.sleep(700);
    };
    await rename("f", "answer", "reply");
    await recordSave("the rename");
    await dragBlock("s");
    await recordSave("the move");
    await addLambdaFromSidebar();
    await recordSave("adding a block");
    await clearDiagram();
    await recordSave("clearing the diagram");
    await run(`document.activeElement?.blur();`);

    for (const [index, step] of ["undo of clear", "undo of add", "undo of move", "undo of rename"].entries()) {
      await ctrlZ();
      await expectSaved(id, step, states[3 - index]!);
    }
    await ctrlZ();
    await Bun.sleep(1_000);
    expect({ saved: await saved(id), errors: await errors() }).toEqual({ saved: states[0]!, errors: [] });
  }, TIMEOUT);

  test("one drag with a 700 ms pause is a single step, and a block added right after it is a separate one", async () => {
    const { id } = await newProject();
    await open(id);
    const original = await saved(id);
    await dragBlock("s", 700);
    await addLambdaFromSidebar();
    const moved = await until("the move and the new block to be saved", async () => {
      const now = await saved(id);
      const jobs = now.blocks.find((b) => b.startsWith("sqs jobs"))!;
      return now.blocks.length === 3 && !original.blocks.includes(jobs) && { blocks: original.blocks.map((b) => (b.startsWith("sqs jobs") ? jobs : b)).sort(), wires: original.wires };
    });
    await cmdZ();
    await expectSaved(id, "first Cmd+Z removes only the added block", moved);
    await cmdZ();
    await expectSaved(id, "second Cmd+Z reverts the whole drag", original);
  }, TIMEOUT);

  test("after a rename here and a block 'elsewhere' added through the API, Cmd+Z restores the name 'answer' and keeps 'elsewhere' on the canvas and in the saved diagram", async () => {
    const { id } = await newProject();
    await open(id);
    const original = await saved(id);
    await rename("f", "answer", "reply");
    await savedAfter(id, "the save after the rename", original);
    const current = await call<Diagram>(API.diagram(id));
    await call(API.diagram(id), "PUT", { ...current, nodes: [...current.nodes, { ...node("e", "sns", "elsewhere"), position: { x: 420, y: 320 } }] });
    await wait("the block added elsewhere to show", `node("e")`, 15_000);
    await run(`document.activeElement?.blur();`);
    await cmdZ();
    await expectSaved(id, "after Cmd+Z", { blocks: [...original.blocks, "sns elsewhere at 420,320"].sort(), wires: original.wires });
    expect({ blocksOnCanvas: await blockCount() }).toEqual({ blocksOnCanvas: 3 });
  }, TIMEOUT);

  test("with the focus in the name field of 'jobs' after deleting 'answer', Cmd/Ctrl+Z is not cancelled (the browser keeps its text undo) and 'answer' stays deleted", async () => {
    const { id } = await newProject();
    await open(id);
    await deleteBlock("f");
    await showNameField("s", "jobs");
    await run(`field("jobs").focus();`);
    const cancelled = [await cmdZ(), await ctrlZ()];
    await Bun.sleep(600);
    expect({ cancelled, blocks: await blockCount() }).toEqual({ cancelled: [false, false], blocks: 1 });
    await run(`document.activeElement?.blur();`);
    await cmdZ();
    await wait("'answer' to come back once the field loses the focus", `node("f")`);
  }, TIMEOUT);

  test("right after a reload, and after opening another project, Cmd/Ctrl+Z changes neither diagram and logs no error", async () => {
    const first = await newProject();
    const second = await newProject();
    await open(first.id);
    await deleteBlock("f");
    const deleted: Saved = { blocks: ["sqs jobs at 420,100"], wires: [] };
    await expectSaved(first.id, "after the delete", deleted);

    await open(first.id, 1);
    await cmdZ();
    await ctrlZ();
    await Bun.sleep(1_000);
    const afterReload = { blocks: await blockCount(), saved: await saved(first.id), errors: await errors() };

    await open(second.id);
    await deleteBlock("f");
    await expectSaved(second.id, "after the delete in the second project", deleted);
    await run(`q("back-home").click();`);
    await until("the link to the first project", () => run(`const a = document.querySelector('a.project-open[href="/projects/${first.id}"]'); a?.click(); return !!a;`));
    await wait("the first project", `location.pathname === "/projects/${first.id}" && document.querySelectorAll(".react-flow__node").length === 1`);
    await cmdZ();
    await ctrlZ();
    await Bun.sleep(1_000);
    const afterSwitch = { blocks: await blockCount(), saved: await saved(first.id), other: await saved(second.id), errors: await errors() };

    expect({ afterReload, afterSwitch }).toEqual({
      afterReload: { blocks: 1, saved: deleted, errors: [] },
      afterSwitch: { blocks: 1, saved: deleted, other: deleted, errors: [] },
    });
  }, TIMEOUT);
});

describe("documentation of the shortcut", () => {
  test("one file under docs/ describes Cmd+Z and Ctrl+Z on the canvas with the 500 ms grouping, the limit of 100, text fields, dialogs and reload", async () => {
    const docs = join(REPO, "docs");
    const files = (await readdir(docs, { recursive: true })).filter((f) => f.endsWith(".md"));
    const facts: Record<string, RegExp> = {
      "Cmd+Z": /(Cmd|⌘)\s*(\/\s*Ctrl)?\s*\+?\s*Z\b/i,
      "Ctrl+Z": /Ctrl\s*\+\s*Z\b/i,
      "500 ms grouping": /\b500\s*ms\b|half a second/i,
      "limit of 100": /\b100\b/,
      "text fields": /text (field|input|box)/i,
      "dialogs": /dialog/i,
      "reload": /reload/i,
    };
    const missingByFile = await Promise.all(
      files.map(async (file) => {
        const text = await readFile(join(docs, file), "utf8");
        return { file, missing: Object.keys(facts).filter((fact) => !facts[fact]!.test(text)) };
      }),
    );
    const best = missingByFile.sort((a, b) => a.missing.length - b.missing.length)[0]!;
    expect({ closestFile: best.file, missing: best.missing }).toEqual({ closestFile: best.file, missing: [] });
  });
});
