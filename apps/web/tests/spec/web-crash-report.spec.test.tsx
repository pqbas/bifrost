import { afterAll, afterEach, beforeAll, beforeEach, expect, mock, test } from "bun:test";
import { join } from "node:path";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { API_TOKEN_HEADER, API_TOKEN_META, emptyDiagram } from "@bifrost/shared";
import { createElement, type FunctionComponent } from "react";
import type { FakeProject } from "../fake-api";
import { mountApp, type MountedApp } from "../mount-app";

const CRASHES = "/api/web/crashes";
const TOKEN = "web-token-0123456789";
const STACK = "Error: crash\n    at bifrostCrashFrame (crash.tsx:1:1)";
const block = { id: "n", kind: "lambda" as const, name: "take-order", position: { x: 0, y: 0 } };
const ORDERS: FakeProject = { id: "894fbe5d-bcb4-4c78-a74a-0631fb23fb7f", name: "Orders shop", diagram: { ...emptyDiagram("Orders shop"), nodes: [block] } };

interface Report {
  method: string;
  token: string | null;
  body: unknown;
}

const CHILD = "WEB_CRASH_REPORT_CHILD";
const SPEC = "apps/web/tests/spec/web-crash-report.spec.test.tsx";
const ONE_REPORT = "a crash on a project screen sends exactly one POST /api/web/crashes with the API token, the error message and the stack; a message over 2000 characters is cut at a space";
const SEND_FAILS = "when sending the crash report fails (network error or 401), the error screen stays as today: 1 request, no retry, no reload, no extra message";

let thrown = "";
let answer: () => Promise<Response>;
let reports: Report[] = [];
let app: MountedApp | null = null;
const originals = { error: console.error, warn: console.warn };
const register = GlobalRegistrator.register;
const NativeResponse = Response;

function registerWithTokenMetaLikeTheServedPage(...args: Parameters<typeof register>): void {
  register.apply(GlobalRegistrator, args);
  const meta = document.createElement("meta");
  meta.name = API_TOKEN_META;
  meta.content = TOKEN;
  document.head.append(meta);
}

const button = (label: string): HTMLElement | undefined => [...document.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent?.trim() === label);
const screenShown = (): boolean => (document.body.textContent?.includes("Something went wrong on this screen.") ?? false) && button("Reload") !== undefined && button("Back to projects") !== undefined;

async function crash(message: string): Promise<void> {
  thrown = message;
  app = await mountApp({ path: `/projects/${ORDERS.id}`, projects: [ORDERS] });
  await app.waitFor(screenShown, "the error screen");
  await app.waitFor(() => reports.length > 0, `the crash report (POST ${CRASHES} sent 0 times)`);
  await app.perform(() => Bun.sleep(100));
}

async function runInFreshProcess(pattern: string): Promise<void> {
  const child = Bun.spawn([process.execPath, "test", `./${SPEC}`, "-t", pattern], {
    cwd: import.meta.path.slice(0, -SPEC.length),
    env: { ...process.env, NODE_ENV: "test", [CHILD]: "1" },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([new NativeResponse(child.stdout).text(), new NativeResponse(child.stderr).text(), child.exited]);
  const output = Bun.stripANSI(`${stdout}\n${stderr}`);
  expect({ code, onePass: /^\s*1 pass$/m.test(output), noFail: /^\s*0 fail$/m.test(output) }, output).toEqual({ code: 0, onePass: true, noFail: true });
}

if (process.env[CHILD] === "1") {
  beforeAll(async () => {
    GlobalRegistrator.register = registerWithTokenMetaLikeTheServedPage;
    const fakePath = join(import.meta.dir, "../fake-api.ts");
    const fake = { ...(await import("../fake-api")) };
    const create = fake.createFakeApi;
    mock.module(fakePath, () => ({
      ...fake,
      createFakeApi: (...args: Parameters<typeof create>) => {
        const api = create(...args);
        return {
          requests: api.requests,
          async fetch(input: string | URL | Request, init?: RequestInit) {
            const request = typeof input === "object" && "url" in input ? input : null;
            const url = new URL(request?.url ?? String(input), location.href);
            if (url.pathname !== CRASHES) return api.fetch(input, init);
            const headers = new Headers((init?.headers ?? request?.headers) as Record<string, string>);
            const body = init?.body ?? (request ? await request.clone().text() : "");
            reports.push({ method: (init?.method ?? request?.method ?? "GET").toUpperCase(), token: headers.get(API_TOKEN_HEADER), body: JSON.parse(String(body)) });
            return answer();
          },
        };
      },
    }));

    GlobalRegistrator.register({ url: "http://127.0.0.1:47210/" });
    try {
      const path = Bun.resolveSync("@xyflow/react", join(import.meta.dir, "../../src"));
      const real = { ...((await import(path)) as Record<string, unknown>) };
      const Real = real.ReactFlow as FunctionComponent<object>;
      const Faulty = (props: object) => {
        if (!thrown) return createElement(Real, props);
        const error = new Error(thrown);
        error.stack = STACK;
        throw error;
      };
      mock.module(path, () => ({ ...real, ReactFlow: Faulty }));
    } finally {
      await GlobalRegistrator.unregister();
    }
  });

  beforeEach(() => {
    reports = [];
    console.error = console.warn = () => {};
  });

  afterEach(async () => {
    thrown = "";
    await app?.unmount().catch(() => {});
    app = null;
    Object.assign(console, originals);
  });

  afterAll(() => {
    GlobalRegistrator.register = register;
  });

  test(ONE_REPORT, async () => {
    answer = async () => new NativeResponse(null, { status: 204 });
    await crash("canvas exploded");
    expect({ reports }).toEqual({ reports: [{ method: "POST", token: TOKEN, body: { message: "canvas exploded", stack: STACK } }] });
    await app!.unmount();
    app = null;

    reports = [];
    const word = "abcdefghi ";
    await crash(`${word.repeat(199)}LASTWORD-that-does-not-fit-in-the-limit`);
    const sent = (reports[0]!.body as { message: string }).message;
    expect({ fits: sent.length <= 2000, keepsHalfWord: sent.includes("LASTWORD"), keepsWholeWords: sent.startsWith(word.repeat(198)) }).toEqual({ fits: true, keepsHalfWord: false, keepsWholeWords: true });
  });

  test(SEND_FAILS, async () => {
    const failures: [string, () => Promise<Response>][] = [
      ["network error", () => Promise.reject(new TypeError("Failed to fetch"))],
      ["401", async () => new NativeResponse(JSON.stringify({ error: "bad token", code: "api_token" }), { status: 401, headers: { "content-type": "application/json" } })],
    ];
    for (const [how, fail] of failures) {
      reports = [];
      answer = fail;
      let reloads = 0;
      thrown = "canvas exploded";
      app = await mountApp({ path: `/projects/${ORDERS.id}`, projects: [ORDERS] });
      Object.defineProperty(window.location, "reload", { configurable: true, value: () => void reloads++ });
      await app.waitFor(screenShown, "the error screen");
      await app.perform(() => Bun.sleep(150));
      expect({ how, requests: reports.length, reloads, screen: screenShown(), mentionsFailure: /Failed to fetch|bad token/.test(document.body.textContent ?? "") }).toEqual({ how, requests: 1, reloads: 0, screen: true, mentionsFailure: false });
      await app.unmount();
      app = null;
    }
  });
} else {
  test(ONE_REPORT, () => runInFreshProcess("sends exactly one POST"), 30_000);
  test(SEND_FAILS, () => runInFreshProcess("when sending the crash report fails"), 30_000);
}
