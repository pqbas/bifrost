import { afterAll, beforeAll, expect, test } from "bun:test";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { API, API_TOKEN_HEADER, DEPLOY_API, type BlockKind } from "@bifrost/shared";
import { emptyWorkspace, node } from "../../../server/tests/fixtures.js";

const ACCOUNT = "123456789012";
const REPO = resolve(import.meta.dir, "../../../..");
const BLOCKS: { id: string; kind: BlockKind; name: string; x: number }[] = [
  { id: "fn", kind: "lambda", name: "worker", x: 0 },
  { id: "queue", kind: "sqs", name: "orders", x: 220 },
  { id: "gfn", kind: "cloudFunctions", name: "resize", x: 440 },
  { id: "topic", kind: "pubsub", name: "events", x: 660 },
];
const WITH_CODE = ["fn", "gfn"];
const STATE_TEXT: Record<string, string> = {
  synced: "Synced",
  differs: "With differences",
  missing: "Missing",
  not_deployed: "Not deployed",
  unchecked: "Could not be checked",
  pending: "Not checked yet",
};

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
interface Seen {
  id: string;
  state: string;
  label: string | null;
  title: string | null;
  icon: Box;
  sync: Box;
  badge: Box | null;
  mark: Box | null;
  handle: Box;
  name: Box;
  syncOnTop: boolean;
  handleOnTop: boolean;
}
interface Snapshot {
  when: string;
  blocks: Seen[];
}

let root = "";
let api = "";
let token = "";
let dev: ChildProcess | undefined;
let server: Bun.Subprocess | undefined;
let front: ReturnType<typeof Bun.serve> | undefined;
let view: InstanceType<typeof Bun.WebView> | undefined;
const snapshots: Snapshot[] = [];

const READ_CANVAS = `(() => {
  const box = (r) => ({ x: r.x, y: r.y, width: r.width, height: r.height });
  const pseudo = (element, which) => {
    const style = getComputedStyle(element, which);
    if (style.content === "none" || style.content === "normal" || style.display === "none" || style.position !== "absolute") return null;
    const outer = element.getBoundingClientRect();
    const scale = outer.width / element.offsetWidth;
    const px = (value) => parseFloat(value) || 0;
    const extra = (a, b) => style.boxSizing === "border-box" ? 0 : px(style["padding" + a]) + px(style["padding" + b]) + px(style["border" + a + "Width"]) + px(style["border" + b + "Width"]);
    const shift = style.transform === "none" ? { m41: 0, m42: 0 } : new DOMMatrix(style.transform);
    return {
      content: style.content,
      x: outer.x + (element.clientLeft + px(style.left) + px(style.marginLeft) + shift.m41) * scale,
      y: outer.y + (element.clientTop + px(style.top) + px(style.marginTop) + shift.m42) * scale,
      width: (px(style.width) + extra("Left", "Right")) * scale,
      height: (px(style.height) + extra("Top", "Bottom")) * scale,
    };
  };
  const onTop = (element) => {
    const r = element.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return hit !== null && element.contains(hit);
  };
  return [...document.querySelectorAll(".react-flow__node")].map((node) => {
    const sync = node.querySelector('[data-testid="block-sync"]');
    const icon = node.querySelector(".block-icon");
    const handle = node.querySelector(".react-flow__handle-top");
    const name = node.querySelector(".block-name");
    if (!sync || !icon || !handle || !name) return null;
    const overlays = [node, ...node.querySelectorAll("*")]
      .filter((element) => !sync.contains(element) && !element.classList.contains("react-flow__handle"))
      .flatMap((element) => [pseudo(element, "::before"), pseudo(element, "::after")])
      .filter(Boolean);
    const isBadge = (o) => o.content.includes("</>");
    return {
      id: node.dataset.id,
      state: sync.dataset.syncState,
      label: sync.getAttribute("aria-label"),
      title: sync.getAttribute("title"),
      icon: box(icon.getBoundingClientRect()),
      sync: box(sync.getBoundingClientRect()),
      badge: overlays.find(isBadge) ?? null,
      mark: overlays.find((o) => !isBadge(o)) ?? null,
      handle: box(handle.getBoundingClientRect()),
      name: box(name.getBoundingClientRect()),
      syncOnTop: onTop(sync),
      handleOnTop: onTop(handle),
    };
  }).filter(Boolean);
})()`;

async function until<T>(what: string, attempt: () => Promise<T | null | undefined | false>): Promise<T> {
  const deadline = Date.now() + 20_000;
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

async function startApp(cloudFile: string): Promise<string> {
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
    BIFROST_SIMULATED_CLOUD_FILE: cloudFile,
  };
  server = Bun.spawn([process.execPath, join(REPO, "apps/server/src/main.ts")], { cwd: root, env, stdout: "ignore", stderr: "inherit" });
  dev = spawn(process.execPath, ["run", "dev", "--host", "127.0.0.1", "--port", String(vitePort), "--strictPort"], { cwd: join(REPO, "apps/web"), env: { ...env, HOME: process.env.HOME ?? root }, stdio: "ignore", detached: true });
  await until("the API", async () => {
    token = (await Bun.file(env.BIFROST_TOKEN_FILE).text()).trim();
    return token && (await fetch(`${api}${API.health}`, { headers: { [API_TOKEN_HEADER]: token } })).ok;
  });
  await until("the web", async () => (await fetch(`${vite}/`)).ok);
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
      return fetch(`${toApi ? api : vite}${pathname}${search}`, { method: req.method, headers, body, signal: req.signal });
    },
  });
  return `http://127.0.0.1:${front.port}`;
}

async function snapshot(when: string, states: Record<string, string>, marked = false): Promise<void> {
  let seen: Seen[] = [];
  await until(`the canvas ${when} with states ${JSON.stringify(states)}`, async () => {
    seen = (await view!.evaluate(READ_CANVAS)) as Seen[];
    const ready = seen.length === BLOCKS.length && seen.every((b) => b.state === states[b.id] && (!marked || b.mark));
    if (!ready) throw new Error(`saw ${JSON.stringify(seen.map((b) => [b.id, b.state, b.mark ? "marked" : "no mark"]))}`);
    return true;
  });
  snapshots.push({ when, blocks: seen });
}

const all = (state: string) => Object.fromEntries(BLOCKS.map((b) => [b.id, state]));

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "bifrost-indicator-"));
  const cloudFile = join(root, "cloud.json");
  const readCloud = async () => JSON.parse(await readFile(cloudFile, "utf8").catch(() => "{}")) as { projects?: Record<string, { address: string; changed?: boolean }[]> };
  const setCloud = async (values: object) => writeFile(cloudFile, JSON.stringify({ ...(await readCloud()), ...values }));
  await setCloud({ access: { aws: "wait", gcp: "wait" } });
  const web = await startApp(cloudFile);

  const project = await call<{ id: string }>(API.projects, "POST", { name: "Shop" });
  await call(API.diagram(project.id), "PUT", { ...emptyWorkspace(), nodes: BLOCKS.map((b) => ({ ...node(b.id, b.kind, b.name), position: { x: b.x, y: 100 } })) });
  const { projects: clouds } = await call<{ projects: { id: string }[] }>(`${DEPLOY_API.status(project.id)}/gcp/projects`);
  const settings = (reviewPlan: boolean) => call(DEPLOY_API.settings(project.id), "PUT", { profile: "default", region: "us-east-1", reviewPlan, gcp: { project: clouds[0]!.id, region: "us-central1" } });
  await settings(true);
  const gcp = await call(`${DEPLOY_API.status(project.id)}/gcp/identity`);
  await call(DEPLOY_API.start(project.id), "POST", { kind: "deploy", account: ACCOUNT, gcp });
  const runNow = async () => (await call<{ run: { id: string; status: string } | null }>(DEPLOY_API.status(project.id))).run;
  const review = await until("the plan to review", async () => {
    const run = await runNow();
    return run?.status === "review" ? run : null;
  });

  view = new Bun.WebView({ width: 1600, height: 1000 });
  await view.navigate(`${web}/projects/${project.id}`);
  await until("the deploy panel button", async () => view!.evaluate(`document.querySelector('[data-testid="deploy-toggle"]') !== null`));
  await view.evaluate(`document.querySelector('[data-testid="deploy-toggle"]').click()`);
  await snapshot("while the plan waits for review", all("pending"));

  await call(DEPLOY_API.approve(project.id, review.id), "POST", {});
  await until("the deploy to succeed", async () => (await runNow())?.status === "succeeded");
  await snapshot("while the first cloud check is running", all("pending"));

  const projects = (await readCloud()).projects ?? {};
  const resources = (projects[project.id] ?? [])
    .filter((r) => !r.address.startsWith("aws_sqs_queue.orders"))
    .map((r) => (r.address.startsWith("aws_lambda_function.") ? { ...r, changed: true } : r));
  await setCloud({ projects: { ...projects, [project.id]: resources }, access: { aws: "ready", gcp: "logged-out" } });
  const check = async () => {
    await settings(true);
    await settings(false);
    await call(`${DEPLOY_API.status(project.id)}/check`, "POST");
  };
  await check();
  await snapshot("after a check with Google Cloud signed out", { fn: "differs", queue: "missing", gfn: "unchecked", topic: "unchecked" });

  await setCloud({ access: { aws: "ready", gcp: "ready" } });
  await check();
  await snapshot("after a check of both clouds", { fn: "differs", queue: "missing", gfn: "synced", topic: "synced" });
}, 90_000);

afterAll(async () => {
  view?.close();
  await front?.stop(true);
  if (dev?.pid) process.kill(-dev.pid, "SIGKILL");
  server?.kill("SIGKILL");
  await server?.exited;
  await rm(root, { recursive: true, force: true });
});

const overlap = (a: Box, b: Box): boolean => a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5;
const centerY = (b: Box) => b.y + b.height / 2;
const centerX = (b: Box) => b.x + b.width / 2;
const offenders = (bad: (block: Seen) => boolean): string[] => snapshots.flatMap((s) => s.blocks.filter(bad).map((b) => `${b.id} (${b.state}) ${s.when}`));

const afterReview = (bad: (block: Seen) => boolean): string[] => offenders(bad).filter((entry) => !entry.includes("waits for review"));

test("the cloud state indicator has its center in the top half of the icon, at the same offset (within 1px) on all 4 blocks in every state, loading included", () => {
  const offsets = snapshots.flatMap((s) => s.blocks.map((b) => ({ x: (b.sync.x - b.icon.x) / b.icon.width, y: (b.sync.y - b.icon.y) / b.icon.height, size: b.icon.width })));
  const first = offsets[0]!;
  expect({
    inBottomHalf: offenders((b) => centerY(b.sync) >= centerY(b.icon)),
    offsetsThatDiffer: offsets.filter((o) => Math.abs(o.x - first.x) * o.size > 1 || Math.abs(o.y - first.y) * o.size > 1).length,
  }).toEqual({ inBottomHalf: [], offsetsThatDiffer: 0 });
});

test("on blocks with code (Lambda and Cloud Functions) the indicator does not overlap the </> badge (0 overlaps)", () => {
  expect({ withoutBadge: offenders((b) => WITH_CODE.includes(b.id) && !b.badge) }).toEqual({ withoutBadge: [] });
  expect({ indicatorOverBadge: offenders((b) => b.badge !== null && overlap(b.sync, b.badge)) }).toEqual({ indicatorOverBadge: [] });
});

test("on blocks with a deploy mark (+ in review, done after the run), with or without code, the indicator does not overlap the mark (0 overlaps)", () => {
  expect({ blocksSeenWithMark: new Set(snapshots.flatMap((s) => s.blocks.filter((b) => b.mark).map((b) => b.id))).size }).toEqual({ blocksSeenWithMark: BLOCKS.length });
  expect({ indicatorOverMark: offenders((b) => b.mark !== null && overlap(b.sync, b.mark)) }).toEqual({ indicatorOverMark: [] });
});

test("the indicator leaves the top center connection point free: no overlap with it and the point is still what a pointer hits", () => {
  expect({
    indicatorOverConnectionPoint: offenders((b) => overlap(b.sync, b.handle)),
    connectionPointCovered: afterReview((b) => !b.handleOnTop),
  }).toEqual({ indicatorOverConnectionPoint: [], connectionPointCovered: [] });
});

test("the indicator does not overlap the block name (0 overlaps)", () => {
  expect({ indicatorOverName: offenders((b) => overlap(b.sync, b.name)) }).toEqual({ indicatorOverName: [] });
});

test("the indicator receives the pointer at its center (nothing covers it) and keeps its state text, such as 'Missing', as tooltip and accessible label", () => {
  expect({
    hidden: afterReview((b) => !b.syncOnTop),
    wrongTooltip: offenders((b) => b.title !== STATE_TEXT[b.state]),
    wrongLabel: offenders((b) => b.label !== STATE_TEXT[b.state]),
  }).toEqual({ hidden: [], wrongTooltip: [], wrongLabel: [] });
});

test("regression: the </> badge stays at the bottom right of the icon and the deploy mark at the top right", () => {
  expect({
    badgeMoved: offenders((b) => b.badge !== null && !(centerX(b.badge) > centerX(b.icon) && centerY(b.badge) > centerY(b.icon))),
    markMoved: offenders((b) => b.mark !== null && !(centerX(b.mark) > centerX(b.icon) && centerY(b.mark) < centerY(b.icon))),
  }).toEqual({ badgeMoved: [], markMoved: [] });
});
