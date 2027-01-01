import { afterAll, beforeAll, expect, test } from "bun:test";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { API, API_TOKEN_HEADER, DEPLOY_API } from "@bifrost/shared";
import { emptyWorkspace, node } from "../../../server/tests/fixtures.js";

const REPO = resolve(import.meta.dir, "../../../..");
const SHOT = join(REPO, ".features/state/feat-style-web-replace-left-stripe-callouts-w/billing-warning.png");
const TIMEOUT = 60_000;
const FIRST = "sandbox-project";
const SECOND = "simulated-project";
const warningText = (project: string) => `${project} has no billing account, so the deploy will fail.`;
const LONGEST_PROJECT_ID = "bifrost-billing-test-0101-long";

interface Seen {
  open: boolean;
  warning: string | null;
  link: { text: string; href: string | null; target: string | null } | null;
  canStart: boolean;
}

/** Helpers that run in the page. The dialog is found by role, its buttons and fields by their visible names. */
const PAGE = `
  const dialog = () => document.querySelector('[role="dialog"], [role="alertdialog"], dialog[open]');
  const text = (e) => (e.textContent ?? "").trim();
  const buttons = (root) => [...(root?.querySelectorAll("button") ?? [])];
  const startButton = () => buttons(dialog()).find((b) => /^deploy/i.test(text(b)));
  const projectField = () => [...(dialog()?.querySelectorAll("input, select") ?? [])].find((f) =>
    /project/i.test([f.getAttribute("aria-label"), f.name, f.id, f.dataset.testid, f.placeholder, ...[...(f.labels ?? [])].map(text)].join(" ")));
`;

let root = "";
let cloudFile = "";
let api = "";
let token = "";
let web = "";
let projectId = "";
let dev: ChildProcess | undefined;
let server: Bun.Subprocess | undefined;
let front: ReturnType<typeof Bun.serve> | undefined;
let view: InstanceType<typeof Bun.WebView> | undefined;

async function until<T>(what: string, attempt: () => Promise<T | null | undefined | false>): Promise<T> {
  const deadline = Date.now() + 10_000;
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
  root = await mkdtemp(join(tmpdir(), "bifrost-billing-web-"));
  cloudFile = join(root, "cloud.json");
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
  web = `http://127.0.0.1:${front.port}`;
  projectId = (await call<{ id: string }>(API.projects, "POST", { name: "Shop" })).id;
  await call(API.diagram(projectId), "PUT", { ...emptyWorkspace(), nodes: [node("topic", "pubsub", "events")] });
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

const billing = (values: Record<string, string>) => writeFile(cloudFile, JSON.stringify({ billing: values }));
const run = <T = unknown>(body: string) => view!.evaluate(`(() => { ${PAGE} ${body} })()`) as Promise<T>;
const seen = () =>
  run<Seen>(`
    const warning = document.querySelector('[data-testid="deploy-gcp-billing-warning"]');
    const link = document.querySelector('[data-testid="deploy-gcp-billing-link"]');
    const start = startButton();
    return {
      open: Boolean(dialog()),
      warning: warning ? text(warning) : null,
      link: link ? { text: text(link), href: link.getAttribute("href"), target: link.getAttribute("target") } : null,
      canStart: Boolean(start) && !start.disabled,
    };`);

const seeUntil = async (what: string, ready: (s: Seen) => boolean): Promise<Seen> => {
  let last: Seen | null = null;
  return until(what, async () => {
    last = await seen();
    return ready(last) ? last : null;
  }).catch(() => {
    throw new Error(`timed out waiting for ${what}; the page showed ${JSON.stringify(last)}`);
  });
};

async function openDialog(): Promise<void> {
  await until("the Deploy button of the deploy panel", () =>
    run(`
      const button = buttons(document.querySelector('[data-testid="deploy-panel"]')).find((b) => /^deploy/i.test(text(b)) && b.dataset.testid !== "deploy-toggle" && !b.disabled);
      if (!button) { const toggle = document.querySelector('[data-testid="deploy-toggle"]'); if (toggle && !document.querySelector('[data-testid="deploy-panel"]')) toggle.click(); return false; }
      button.click();
      return true;`),
  );
  await seeUntil("the Deploy dialog", (s) => s.open);
}

/** A fresh page with `project` saved and the Deploy dialog open. */
async function openFor(project: string): Promise<void> {
  await call(DEPLOY_API.settings(projectId), "PUT", { profile: "default", region: "us-east-1", reviewPlan: false, gcp: { project, region: "us-central1" } });
  await view!.navigate("about:blank");
  await view!.navigate(`${web}/projects/${projectId}`);
  await openDialog();
}

async function choose(project: string): Promise<void> {
  await until("a Google Cloud project field in the Deploy dialog", () =>
    run(`
      const field = projectField();
      if (!field || field.disabled) return false;
      const proto = field instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
      field.focus();
      Object.getOwnPropertyDescriptor(proto, "value").set.call(field, ${JSON.stringify(project)});
      field.dispatchEvent(new Event("input", { bubbles: true }));
      field.dispatchEvent(new Event("change", { bubbles: true }));
      field.blur();
      return true;`),
  );
  const saved = async () => (await call<{ settings: { gcp?: { project: string } | null } }>(DEPLOY_API.status(projectId))).settings.gcp?.project === project;
  // Enter only if leaving the field didn't save, so that one choice never saves twice.
  await Bun.sleep(500);
  if (!(await saved())) await run(`projectField()?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));`);
  await until(`${project} to be saved`, saved);
}

const countWarningTextLines = () =>
  run<number>(`
    const walker = document.createTreeWalker(document.querySelector('[data-testid="deploy-gcp-billing-warning"]'), NodeFilter.SHOW_TEXT);
    const rects = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      rects.push(...[...range.getClientRects()].filter((r) => r.width > 0));
    }
    let lines = 0;
    let last = -Infinity;
    for (const r of rects.sort((a, b) => a.top + a.height / 2 - (b.top + b.height / 2))) {
      const center = r.top + r.height / 2;
      if (center - last > r.height / 2) { lines++; last = center; }
    }
    return lines;`);

const withoutWhitespace = (value: string) => value.replace(/\s+/g, "");

test("for a project without billing with a 30-character ID, the Deploy dialog warning reads exactly '<project> has no billing account, so the deploy will fail.' plus a 'Link billing' link to its billing page (target _blank), in at most 2 lines, with Deploy enabled", async () => {
  await billing({ [LONGEST_PROJECT_ID]: "missing" });
  await openFor(LONGEST_PROJECT_ID);
  const shown = await seeUntil("the billing warning with an enabled Deploy button", (s) => s.warning !== null && s.canStart);
  await Bun.write(SHOT, await view!.screenshot());
  const lines = await countWarningTextLines();
  expect({
    warning: withoutWhitespace(shown.warning!),
    link: shown.link,
    atMostTwoLines: lines >= 1 && lines <= 2,
    canStart: shown.canStart,
  }).toEqual({
    warning: withoutWhitespace(`${warningText(LONGEST_PROJECT_ID)} Link billing`),
    link: { text: "Link billing", href: `https://console.cloud.google.com/billing/linkedaccount?project=${LONGEST_PROJECT_ID}`, target: "_blank" },
    atMostTwoLines: true,
    canStart: true,
  });
}, TIMEOUT);

test("changing the project inside the open dialog shows or removes the warning for the chosen project, and a late 'missing' answer about the previous project shows no warning", async () => {
  await billing({ [FIRST]: "wait", [SECOND]: "active" });
  await openFor(FIRST);
  const checking = await seeUntil("an enabled Deploy button while billing is being checked", (s) => s.canStart);
  await choose(SECOND);
  await billing({ [FIRST]: "missing", [SECOND]: "active" });
  await Bun.sleep(1500);
  const late = await seen();
  await choose(FIRST);
  const back = await seeUntil(`the warning of ${FIRST}`, (s) => s.warning !== null);
  await choose(SECOND);
  await seeUntil(`no warning for ${SECOND}`, (s) => s.warning === null && s.canStart);
  await billing({ [SECOND]: "missing" });
  await choose(FIRST);
  await seeUntil(`no warning for ${FIRST}`, (s) => s.warning === null && s.canStart);
  await choose(SECOND);
  const other = await seeUntil(`the warning of ${SECOND}`, (s) => s.warning !== null);
  expect({
    whileChecking: checking.warning,
    afterLateAnswer: late.warning,
    backNamesFirst: back.warning!.includes(warningText(FIRST)),
    otherNamesSecond: other.warning!.includes(warningText(SECOND)),
  }).toEqual({ whileChecking: null, afterLateAnswer: null, backNamesFirst: true, otherNamesSecond: true });
}, TIMEOUT);

test("after billing is linked, closing and reopening the Deploy dialog shows no billing warning (warning is null)", async () => {
  await billing({ [FIRST]: "missing" });
  await openFor(FIRST);
  await seeUntil("the billing warning", (s) => s.warning !== null);
  await billing({ [FIRST]: "active" });
  await until("the dialog to close", async () => {
    await run(`
      const close = buttons(dialog()).find((b) => /^(cancel|close)$/i.test(b.getAttribute("aria-label") ?? text(b)));
      close?.click();`);
    return !(await seen()).open;
  });
  await openDialog();
  await seeUntil("an enabled Deploy button", (s) => s.canStart);
  await Bun.sleep(1000);
  expect({ warning: (await seen()).warning }).toEqual({ warning: null });
}, TIMEOUT);
