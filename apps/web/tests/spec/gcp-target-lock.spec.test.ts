import { afterAll, beforeAll, expect, test } from "bun:test";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { API, API_TOKEN_HEADER, DEPLOY_API } from "@bifrost/shared";
import { emptyWorkspace, node } from "../../../server/tests/fixtures.js";

const REPO = resolve(import.meta.dir, "../../../..");
const SHOT = join(REPO, ".features/state/feat-fix-deploy-let-people-change-the-google/editable-target.png");
const TIMEOUT = 60_000;
const HINT = "Resources are deployed here. Destroy them to change it.";
const TIME_FOR_STATUS_TO_RENDER = 1500;

let root = "";
let api = "";
let token = "";
let web = "";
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
  root = await mkdtemp(join(tmpdir(), "bifrost-gcp-lock-web-"));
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

const run = <T = unknown>(body: string) =>
  view!.evaluate(`(() => {
    const text = (e) => (e.textContent ?? "").trim();
    const dialog = () => document.querySelector('[role="dialog"], [role="alertdialog"], dialog[open]');
    const field = (pattern) => [...document.querySelectorAll("input, select")].find((f) =>
      pattern.test([f.getAttribute("aria-label"), f.name, f.id, f.dataset.testid, f.placeholder, ...[...(f.labels ?? [])].map(text)].join(" ")));
    ${body}
  })()`) as Promise<T>;

test("in the Deploy dialog of a deployed Vertex AI only diagram, the Google Cloud project and region fields are editable and the hint 'Resources are deployed here. Destroy them to change it.' is absent", async () => {
  const { id } = await call<{ id: string }>(API.projects, "POST", { name: "Models" });
  await call(API.diagram(id), "PUT", { ...emptyWorkspace(), nodes: [node("ai", "vertexAi", "Model")] });
  await call(DEPLOY_API.settings(id), "PUT", { profile: "default", region: "us-east-1", reviewPlan: false, gcp: { project: "sandbox-project", region: "us-central1" } });
  const gcp = await call(`${DEPLOY_API.status(id)}/gcp/identity`);
  await call(DEPLOY_API.start(id), "POST", { kind: "deploy", gcp });
  await until("the deploy to succeed", async () => {
    const status = await call<{ busy: boolean; run: { status: string } | null }>(DEPLOY_API.status(id));
    return !status.busy && status.run?.status === "succeeded";
  });

  await view!.navigate(`${web}/projects/${id}`);
  await until("the Deploy dialog", () =>
    run(`
      if (dialog()) return true;
      [...document.querySelectorAll("button")].find((b) => text(b) === "Deploy" && !b.disabled)?.click();
      return false;`),
  );
  await Bun.sleep(TIME_FOR_STATUS_TO_RENDER);
  await Bun.write(SHOT, await view!.screenshot());
  const shown = await run<{ project: string; region: string; hint: boolean }>(`
    const state = (f) => !f ? "not shown" : f.matches(":disabled") || f.readOnly ? "locked" : "editable";
    return { project: state(field(/project/i)), region: state(field(/region/i)), hint: document.body.innerHTML.includes(${JSON.stringify(HINT)}) };`);
  expect(shown).toEqual({ project: "editable", region: "editable", hint: false });
}, TIMEOUT);
