import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { API, API_TOKEN_HEADER, SYSTEM_API } from "@bifrost/shared";

const REPO = resolve(import.meta.dir, "../../../..");
const SHOT = join(REPO, ".features/state/feat-1-feat-web-first-run-setup-guide-with-a/setup-guide-tools.png");
const TIMEOUT = 60_000;
const TERRAFORM = ["brew tap hashicorp/tap && brew install hashicorp/tap/terraform", "brew install opentofu"];
const TERRAFORM_URL = "https://developer.hashicorp.com/terraform/install";

let root = "";
let web = "";
let project = "";
let dev: ChildProcess | undefined;
let server: Bun.Subprocess | undefined;
let front: ReturnType<typeof Bun.serve> | undefined;
let view: InstanceType<typeof Bun.WebView> | undefined;

/** What the fake tools check answers. */
let missing = new Set<string>();
let failing = false;
let asked: string[] = [];

function toolsAnswer(clouds: string | null): Response {
  if (failing) return Response.json({ error: "boom" }, { status: 500 });
  const list = clouds?.split(",") ?? [];
  const ids = ["terraform", ...(!clouds || list.includes("aws") ? ["aws"] : []), ...(!clouds || list.includes("gcp") ? ["gcloud"] : []), "gh"];
  const tools = ids.map((id) => {
    const found = !missing.has(id);
    const commands = id === "terraform" ? TERRAFORM : [`brew install fake-${id}`];
    return {
      id,
      label: id === "terraform" ? "Terraform or OpenTofu" : `Fake ${id}`,
      found,
      path: found ? `/opt/bin/${id}` : null,
      version: found ? `${id} 9.9.9` : null,
      required: id === "terraform" || (id === "aws" && list.includes("aws")) || (id === "gcloud" && list.includes("gcp")),
      purpose: `Why ${id}.`,
      install: commands.map((command, i) => ({ kind: "install", note: i ? "Or, with OpenTofu" : null, command })),
      installUrl: id === "terraform" ? TERRAFORM_URL : "https://example.com/install",
    };
  });
  return Response.json({ tools, ready: tools.every((t) => t.found || !t.required) });
}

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

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "bifrost-setup-"));
  const apiPort = await freePort();
  const vitePort = await freePort();
  const api = `http://127.0.0.1:${apiPort}`;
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
  let token = "";
  await until("the API", async () => {
    token = (await Bun.file(env.BIFROST_TOKEN_FILE).text()).trim();
    return token && (await fetch(`${api}${API.health}`, { headers: { [API_TOKEN_HEADER]: token } })).ok;
  }, 20_000);
  await until("the web", async () => (await fetch(`${vite}/`)).ok, 20_000);
  const created = await fetch(`${api}${API.projects}`, { method: "POST", headers: { [API_TOKEN_HEADER]: token, "content-type": "application/json" }, body: JSON.stringify({ name: "Orders" }) });
  project = ((await created.json()) as { id: string }).id;
  front = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    idleTimeout: 0,
    async fetch(req) {
      const { pathname, search, searchParams } = new URL(req.url);
      if (pathname === SYSTEM_API.tools && !searchParams.has("project")) {
        asked.push(search);
        return toolsAnswer(searchParams.get("clouds"));
      }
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

const PAGE = `
  const q = (id) => document.querySelector('[data-testid="' + id + '"]');
  const all = (id, scope = document) => [...scope.querySelectorAll('[data-testid="' + id + '"]')];
  const text = (e) => e?.textContent?.trim() ?? null;
  const step = () => q("setup-guide")?.getAttribute("data-step") ?? q("setup-guide")?.querySelector("[data-step]")?.getAttribute("data-step") ?? null;
  const checked = (cloud) => { const e = q("setup-cloud-" + cloud); const box = e?.matches("input") ? e : e?.querySelector("input"); return box ? box.checked : e?.getAttribute("aria-checked") === "true"; };
  const rows = () => ["terraform", "aws", "gcloud", "gh"].filter((id) => q("setup-tool-" + id));
  const status = (id) => text(q("setup-tool-" + id)?.querySelector('[data-testid="setup-tool-status"]'));
`;
const run = <T = unknown>(body: string) => view!.evaluate(`(() => { ${PAGE} ${body} })()`) as Promise<T>;

/** Waits for the page to show `expected`, then asserts it, so a failure names the field that differs. */
async function shows(expected: Record<string, unknown>, body: Record<string, string>): Promise<void> {
  const script = `return { ${Object.entries(body).map(([key, code]) => `${key}: (${code})`).join(", ")} };`;
  let seen: unknown;
  await until("the page", async () => {
    seen = await run(script);
    return Bun.deepEquals(seen, expected);
  }).catch(() => {});
  expect(seen as Record<string, unknown>).toEqual(expected);
}

const atStep = (step: string | null) => shows({ step }, { step: "step()" });

const pressReturn = () => run(`(document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }));`);

async function click(id: string): Promise<void> {
  await until(`an enabled ${id}`, () => run(`const e = q(${JSON.stringify(id)}); if (!e || e.disabled) return false; e.click(); return true;`));
}

async function load(path = "/"): Promise<void> {
  await view!.navigate("about:blank");
  await view!.navigate(`${web}${path}`);
  await until("the app", () => run(`return !!document.querySelector(".app");`), 15_000);
}

async function freshLaunch(gone: string[] = []): Promise<void> {
  missing = new Set(gone);
  failing = false;
  await load();
  await run(`localStorage.clear();`);
  asked = [];
  await load();
}

/** Lets a guide that would open by itself, or a late dialog, appear before asserting it did not. */
const settle = () => Bun.sleep(700);

async function toTools(...clouds: string[]): Promise<void> {
  await atStep("welcome");
  for (const cloud of clouds) await click(`setup-cloud-${cloud}`);
  await click("setup-continue");
  await atStep("tools");
}

describe("setup guide", () => {
  test("first launch with only AWS and gh missing: Continue disabled until a cloud, Return continues, no gcloud, 'Finish', and a reload doesn't show the guide", async () => {
    await freshLaunch(["gh", "gcloud"]);
    await shows({ step: "welcome", continueDisabled: true }, { step: "step()", continueDisabled: 'q("setup-continue")?.disabled' });
    await click("setup-cloud-aws");
    await shows({ continueDisabled: false }, { continueDisabled: 'q("setup-continue")?.disabled' });
    await pressReturn();
    await shows(
      { step: "tools", rows: ["terraform", "aws", "gh"], gh: "Not found, optional", header: ["done", "current", "upcoming"], ariaCurrent: "step", mentionsGcloud: false },
      {
        step: "step()",
        rows: "rows()",
        gh: 'status("gh")?.replace(/\\s+/g, " ")',
        header: '["welcome", "tools", "ready"].map((s) => q("setup-step-" + s)?.getAttribute("data-status"))',
        ariaCurrent: 'q("setup-step-tools")?.getAttribute("aria-current")',
        mentionsGcloud: '/gcloud|Google Cloud/i.test(q("setup-guide")?.textContent ?? "")',
      },
    );
    expect({ asked: [...new Set(asked)] }).toEqual({ asked: ["?clouds=aws"] });
    await pressReturn();
    await shows({ step: "ready", main: "Finish", tools: "done" }, { step: "step()", main: 'text(q("setup-finish"))', tools: 'q("setup-summary-tools")?.getAttribute("data-status")' });
    await click("setup-finish");
    await atStep(null);
    await load();
    await settle();
    await shows({ step: null, entry: "Setup guide" }, { step: "step()", entry: 'text(q("setup-guide-open"))' });
  }, TIMEOUT);

  test("Google Cloud only with Terraform missing: no aws row, exact commands and link, Copy puts only the command, 'Check again' and window focus turn the row to Found", async () => {
    await freshLaunch(["terraform", "aws"]);
    await toTools("gcp");
    await shows(
      { rows: ["terraform", "gcloud", "gh"], status: "Not found", commands: TERRAFORM, link: TERRAFORM_URL, target: "_blank" },
      {
        rows: "rows()",
        status: 'status("terraform")',
        commands: 'all("setup-tool-command", q("setup-tool-terraform") ?? document.createElement("div")).map((e) => e.textContent)',
        link: 'q("setup-tool-terraform")?.querySelector(\'[data-testid="setup-tool-link"]\')?.getAttribute("href")',
        target: 'q("setup-tool-terraform")?.querySelector(\'[data-testid="setup-tool-link"]\')?.getAttribute("target")',
      },
    );
    await Bun.write(SHOT, await view!.screenshot());
    await run(`window.__copied = []; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t) => { window.__copied.push(t); } } });
      all("setup-tool-copy", q("setup-tool-terraform"))[1].click();`);
    await shows({ copied: ["brew install opentofu"] }, { copied: "window.__copied" });

    missing = new Set(["aws", "gh"]);
    await click("setup-check");
    await shows({ status: true, gh: "Not found, optional" }, { status: 'status("terraform")?.startsWith("Found")', gh: 'status("gh")' });
    missing = new Set(["aws"]);
    await until("the check to finish", () => run(`return q("setup-check") && !q("setup-check").disabled;`));
    await run(`window.dispatchEvent(new Event("focus"));`);
    await shows({ gh: true, step: "tools" }, { gh: 'status("gh")?.startsWith("Found")', step: "step()" });
  }, TIMEOUT);

  test("a failing tools request shows \"Couldn't check the installed tools.\" with a retry and no tool as missing, and the retry shows the real status", async () => {
    await freshLaunch();
    failing = true;
    await toTools("aws");
    await shows(
      { notice: true, rows: [], saysNotFound: false },
      { notice: 'q("setup-check-error")?.textContent.includes("Couldn\'t check the installed tools.")', rows: "rows()", saysNotFound: '/not found/i.test(q("setup-guide")?.textContent ?? "")' },
    );
    failing = false;
    await run(`[...q("setup-check-error").querySelectorAll("button")].find((b) => text(b) === "Try again").click();`);
    await shows({ notice: false, rows: ["terraform", "aws", "gh"], found: true }, { notice: '!!q("setup-check-error")', rows: "rows()", found: 'status("terraform")?.startsWith("Found")' });
  }, TIMEOUT);

  test("Escape with Terraform missing closes the guide without the missing-tools dialog, and a reload reopens it at 'tools' with AWS kept, but not over a project", async () => {
    await freshLaunch(["terraform"]);
    await toTools("aws");
    await view!.press("Escape");
    await atStep(null);
    await settle();
    await shows({ dialog: false }, { dialog: '/missing tools/i.test(document.body.textContent)' });
    await load(`/projects/${project}`);
    await settle();
    await shows({ step: null, entry: true }, { step: "step()", entry: '!!q("setup-guide-open")' });
    await load();
    await atStep("tools");
    await settle();
    await shows({ dialog: false }, { dialog: '/missing tools/i.test(document.body.textContent)' });
    await click("setup-back");
    await shows({ step: "welcome", aws: true, gcp: false }, { step: "step()", aws: 'checked("aws")', gcp: 'checked("gcp")' });
  }, TIMEOUT);

  test("with both clouds and gcloud missing, Ready says 'Finish later' with tools 'missing', and after it a reload reopens at 'ready'", async () => {
    await freshLaunch(["gcloud"]);
    await toTools("aws", "gcp");
    await shows({ rows: ["terraform", "aws", "gcloud", "gh"], gcloud: "Not found" }, { rows: "rows()", gcloud: 'status("gcloud")' });
    await click("setup-continue");
    await shows(
      { main: "Finish later", tools: "missing", next: true },
      { main: 'text(q("setup-finish"))', tools: 'q("setup-summary-tools")?.getAttribute("data-status")', next: 'q("setup-summary-tools")?.textContent.includes("Install Fake gcloud, then check again.")' },
    );
    await click("setup-finish");
    await atStep(null);
    await load();
    await atStep("ready");
  }, TIMEOUT);

  test("'Skip setup' with all required tools found completes it; top bar and command palette reopen at 'welcome' with the cloud kept, and it stays complete", async () => {
    await freshLaunch();
    await toTools("gcp");
    await until("the check to finish", () => run(`return !!q("setup-tool-terraform");`));
    await click("setup-skip");
    await atStep(null);
    await load();
    await settle();
    await atStep(null);

    await click("setup-guide-open");
    await shows({ step: "welcome", aws: false, gcp: true }, { step: "step()", aws: 'checked("aws")', gcp: 'checked("gcp")' });
    await click("setup-skip");
    await atStep(null);

    await click("command-palette-open");
    await until("the 'Setup guide' command", () =>
      run(`const e = [...document.querySelectorAll('[role="option"], [cmdk-item]')].find((o) => /setup guide/i.test(o.textContent)); if (!e) return false; e.click(); return true;`),
    );
    await shows({ step: "welcome", gcp: true }, { step: "step()", gcp: 'checked("gcp")' });
    await click("setup-skip");
    await load();
    await settle();
    await shows({ step: null, entry: true }, { step: "step()", entry: '!!q("setup-guide-open")' });
  }, TIMEOUT);
});
