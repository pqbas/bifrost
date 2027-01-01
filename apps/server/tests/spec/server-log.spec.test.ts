import { afterAll, beforeAll, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { API, API_TOKEN_HEADER, DEPLOY_API, SERVICE_KEYS_API } from "@bifrost/shared";
import { emptyWorkspace, node } from "../fixtures.js";

const ACCOUNT = "123456789012";
const TIMEOUT = 60_000;
const CRASHES = "/api/web/crashes";
const ENV_SECRET = "envsecretvalue-not-real-42";

interface Entry {
  level: string;
  module: string;
  message: string;
  more: string[];
}

let root = "";
let base = "";
let token = "";
let output = "";
let child: Bun.Subprocess<"ignore", "pipe", "pipe">;

async function drain(stream: ReadableStream<Uint8Array>): Promise<void> {
  const decoder = new TextDecoder();
  for await (const chunk of stream) output += decoder.decode(chunk, { stream: true });
}

async function until<T>(what: string, attempt: () => Promise<T | null> | T | null): Promise<T> {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const value = await attempt();
    if (value !== null) return value;
    await Bun.sleep(20);
  }
  throw new Error(`timed out waiting for ${what}`);
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "bifrost-log-"));
  const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  const { port } = probe;
  await probe.stop(true);
  base = `http://127.0.0.1:${port}`;
  const env = {
    PATH: process.env.PATH ?? "",
    HOME: root,
    BIFROST_PORT: String(port),
    BIFROST_URL: base,
    BIFROST_PROJECTS_DIR: join(root, "projects"),
    BIFROST_DATA_DIR: join(root, "data"),
    BIFROST_APP_SUPPORT_DIR: join(root, "support"),
    BIFROST_TOKEN_FILE: join(root, "api.token"),
    BIFROST_SIMULATED_GITHUB: "1",
    BIFROST_SIMULATED_GITHUB_DIR: join(root, "github"),
    BIFROST_SIMULATED_CLOUD: "1",
    BIFROST_SIMULATED_CLOUD_FILE: join(root, "cloud.json"),
    AWS_SECRET_ACCESS_KEY: ENV_SECRET,
  };
  child = Bun.spawn([process.execPath, resolve(import.meta.dir, "../../src/main.ts")], { cwd: root, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  void drain(child.stdout);
  void drain(child.stderr);
  await until("the server", async () => {
    token = (await Bun.file(env.BIFROST_TOKEN_FILE).text().catch(() => "")).trim();
    if (!token) return null;
    const health = await fetch(`${base}${API.health}`, { headers: { [API_TOKEN_HEADER]: token } }).catch(() => null);
    return health?.ok ? true : null;
  });
}, TIMEOUT);

afterAll(async () => {
  child?.kill("SIGKILL");
  await child?.exited;
  await rm(root, { recursive: true, force: true });
});

function logEntriesSince(from: number): Entry[] {
  const found: Entry[] = [];
  let current: Entry | null = null;
  for (const line of output.slice(from).split("\n")) {
    const first = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z (warn|error) \[([^\]]+)\] (.*)$/.exec(line);
    if (first) found.push((current = { level: first[1]!, module: first[2]!, message: first[3]!, more: [] }));
    else if (current && line.startsWith("    ")) current.more.push(line.trim());
    else current = null;
  }
  return found;
}

const head = ({ level, module, message }: Entry) => ({ level, module, message });

async function loggedAfterSettling(from: number, atLeast: number): Promise<Entry[]> {
  const deadline = Date.now() + 2000;
  while (logEntriesSince(from).length < atLeast && Date.now() < deadline) await Bun.sleep(20);
  await Bun.sleep(150);
  return logEntriesSince(from);
}

const request = (path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}): Promise<Response> =>
  fetch(`${base}${path}`, {
    method,
    headers: { [API_TOKEN_HEADER]: token, "content-type": "application/json", ...headers },
    ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });

async function call<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await request(path, method, body);
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text}`);
  return (text ? JSON.parse(text) : null) as T;
}

const newProject = (name: string) => call<{ id: string; folder: string }>(API.projects, "POST", { name });
const queueDiagram = () => ({ ...emptyWorkspace(), nodes: [node("queue", "sqs", "orders")] });

test("a valid crash report answers 204 and leaves one 'error [web]' entry with the message on one line and the stack indented below, or '(no stack)'", async () => {
  let from = output.length;
  const res = await request(CRASHES, "POST", { message: "boom in\nthe canvas", stack: "TypeError: boom\n    at Canvas (index.js:10:5)\nat Flow (index.js:2:1)", extra: "EXTRAFIELD-7c1" });
  expect({ status: res.status, body: await res.text() }).toEqual({ status: 204, body: "" });
  expect({ entries: await loggedAfterSettling(from, 1) }).toEqual({
    entries: [{ level: "error", module: "web", message: "boom in the canvas", more: ["TypeError: boom", "at Canvas (index.js:10:5)", "at Flow (index.js:2:1)"] }],
  });
  expect({ extraFieldLogged: output.includes("EXTRAFIELD-7c1") }).toEqual({ extraFieldLogged: false });

  from = output.length;
  await request(CRASHES, "POST", { message: "thrown text", stack: "" });
  expect({ entries: await loggedAfterSettling(from, 1) }).toEqual({ entries: [{ level: "error", module: "web", message: "thrown text", more: ["(no stack)"] }] });
}, TIMEOUT);

test("a crash report without a valid token answers 401, over 131072 bytes 413 and with a bad field 400 (with the documented error text), and none of them is logged", async () => {
  const from = output.length;
  const mark = "REJECTED-5b2e";
  const answer = async (body: unknown, headers: Record<string, string> = {}) => {
    const res = await request(CRASHES, "POST", body, headers);
    return { status: res.status, error: ((await res.json().catch(() => ({}))) as { error?: string }).error };
  };
  const message = "message must be a string of 1 to 2000 characters";
  const stack = "stack must be a string of up to 16000 characters";

  const noToken = await answer({ message: mark, stack: "" }, { [API_TOKEN_HEADER]: "wrong" });
  expect({ noToken: noToken.status }).toEqual({ noToken: 401 });
  expect({
    tooLarge: await answer({ message: mark, stack: "", padding: "x".repeat(131_072) }),
    notJson: await answer(`{${mark}`),
    notObject: await answer([mark]),
    blankMessage: await answer({ message: "   ", stack: mark }),
    longMessage: await answer({ message: mark.padEnd(2001, "x"), stack: "" }),
    noStack: await answer({ message: mark }),
    longStack: await answer({ message: mark, stack: "x".repeat(16_001) }),
  }).toEqual({
    tooLarge: { status: 413, error: "The crash report is too large." },
    notJson: { status: 400, error: "body must be JSON" },
    notObject: { status: 400, error: "The crash report must be an object." },
    blankMessage: { status: 400, error: message },
    longMessage: { status: 400, error: message },
    noStack: { status: 400, error: stack },
    longStack: { status: 400, error: stack },
  });
  expect({ entries: await loggedAfterSettling(from, 0), contentLogged: output.slice(from).includes(mark) }).toEqual({ entries: [], contentLogged: false });
}, TIMEOUT);

test("secrets in a crash report (API token, saved key, sk- key, AWS key id and secret, Google token, Bearer, environment credential, PRIVATE KEY) are logged as [redacted], keeping the rest of the text", async () => {
  const p = await newProject("Keys");
  await call(API.diagram(p.id), "PUT", { ...emptyWorkspace(), nodes: [node("ai", "externalService", "ai")] });
  const saved = "saved-provider-key-not-real-991";
  await call(SERVICE_KEYS_API.key(p.id, "ai"), "PUT", { service: "openai", value: saved });

  const from = output.length;
  const message = [
    `token=x${token}y`,
    `saved ${saved}.`,
    "key sk-proj-abcdefghijklmnop1234.",
    "id AKIAABCDEFGHIJKLMNOP,",
    'SecretAccessKey: "abc/def+ghi123" end',
    "gcp ya29.abcdefghijklmnop1234 end",
    "auth Bearer abc.def-123 end",
    `env z${ENV_SECRET}z`,
  ].join(" | ");
  const res = await request(CRASHES, "POST", { message, stack: "at call (aws_session_token=FQoGZXIvYXdzEXAMPLE)\n-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC" });
  expect({ status: res.status }).toEqual({ status: 204 });
  expect({ entries: await loggedAfterSettling(from, 1) }).toEqual({
    entries: [
      {
        level: "error",
        module: "web",
        message: [
          "token=x[redacted]y",
          "saved [redacted].",
          "key [redacted].",
          "id [redacted],",
          'SecretAccessKey: "[redacted]" end',
          "gcp [redacted] end",
          "auth Bearer [redacted] end",
          "env z[redacted]z",
        ].join(" | "),
        more: ["at call (aws_session_token=[redacted])", "[redacted]"],
      },
    ],
  });
}, TIMEOUT);

test("a corrupt diagram.json leaves 'warn [diagram] {path}: not valid JSON' and one 'error [http] GET /api/projects/{id}/diagram failed: ...' with stack, without query, header or file values; a 404 adds no entry", async () => {
  const p = await newProject("Broken");
  const file = join(p.folder, "diagram.json");
  await writeFile(file, '{"name": "FILEVALUE-31aa", "key": "sk-filesecretabcdefghijklmnop"');

  let from = output.length;
  const res = await request(`${API.diagram(p.id)}?probe=QUERYVALUE-8d`, "GET", undefined, { "x-probe": "HEADERVALUE-4f" });
  const body = (await res.json()) as { error?: unknown };
  expect({ status: res.status, hasError: typeof body.error }).toEqual({ status: 500, hasError: "string" });
  const found = await loggedAfterSettling(from, 2);
  const warns = found.filter((e) => e.level === "warn");
  const errors = found.filter((e) => e.level === "error");
  expect({ warn: warns[0] && head(warns[0]) }).toEqual({ warn: { level: "warn", module: "diagram", message: `${file}: not valid JSON` } });
  expect({ errorEntries: errors.length, module: errors[0]?.module }).toEqual({ errorEntries: 1, module: "http" });
  const prefix = `GET ${API.diagram(p.id)} failed: `;
  expect({ errorMessageStart: errors[0]?.message.slice(0, prefix.length) }).toEqual({ errorMessageStart: prefix });
  expect({ hasStack: errors[0]!.more.some((line) => line.startsWith("at ")) }).toEqual({ hasStack: true });
  const written = found.flatMap((e) => [e.module, e.message, ...e.more]).join("\n");
  expect({ leaked: ["FILEVALUE-31aa", "sk-filesecret", "QUERYVALUE-8d", "HEADERVALUE-4f", token].filter((s) => written.includes(s)) }).toEqual({ leaked: [] });
  const wholeOutput = output.slice(from);
  expect({ leakedAnywhere: ["FILEVALUE-31aa", "sk-filesecret", "HEADERVALUE-4f", token].filter((s) => wholeOutput.includes(s)) }).toEqual({ leakedAnywhere: [] });

  from = output.length;
  const missing = await request(API.diagram("no-such-project"));
  expect({ status: missing.status, entries: await loggedAfterSettling(from, 0) }).toEqual({ status: 404, entries: [] });
}, TIMEOUT);

test("a new project logs nothing; then each corrupt or unreadable file (settings, deployment, generated Terraform list, code/) leaves a 'warn' of its module with path and cause, without file contents", async () => {
  let from = output.length;
  const p = await newProject("Files");
  await call(API.diagram(p.id), "PUT", queueDiagram());
  await call(DEPLOY_API.status(p.id));
  await call(API.handoff(p.id));
  expect({ newProjectEntries: await loggedAfterSettling(from, 0) }).toEqual({ newProjectEntries: [] });

  const distinctWarnsAfter = async (act: () => Promise<unknown>) => {
    from = output.length;
    await act();
    const warns = (await loggedAfterSettling(from, 1)).filter((e) => e.level === "warn");
    return [...new Set(warns.map((e) => `${e.module} | ${e.message}`))];
  };
  const corrupt = '{"secret": "FILEVALUE-77c0"';
  await mkdir(join(p.folder, "deploy"), { recursive: true });
  for (const name of ["settings.json", "deployment.json"]) {
    const file = join(p.folder, "deploy", name);
    await writeFile(file, corrupt);
    expect({ [name]: await distinctWarnsAfter(() => request(DEPLOY_API.status(p.id))) }).toEqual({ [name]: [`deploy | ${file}: not valid JSON`] });
    await rm(file);
  }

  const list = join(p.folder, "terraform", ".bifrost-generated.json");
  await writeFile(list, corrupt);
  let status = 0;
  const terraform = await distinctWarnsAfter(async () => (status = (await request(API.diagram(p.id), "PUT", queueDiagram())).status));
  expect({ status, terraform }).toEqual({ status: 200, terraform: [`terraform | ${list}: not valid JSON`] });

  const code = join(p.folder, "code");
  await mkdir(code, { recursive: true });
  await chmod(code, 0o000);
  try {
    const handoff = await distinctWarnsAfter(() => request(API.handoff(p.id)));
    const isUnreadableUnderCode = (w: string) => w.startsWith(`handoff | ${code}`) && w.endsWith(": cannot be read (EACCES)");
    expect({ handoff, ok: handoff.length > 0 && handoff.every(isUnreadableUnderCode) }).toEqual({ handoff, ok: true });
  } finally {
    await chmod(code, 0o755);
  }
  expect({ fileContentLogged: output.includes("FILEVALUE-77c0") }).toEqual({ fileContentLogged: false });
}, TIMEOUT);

test("when the deploy log of a run can't be written, the run still ends 'succeeded' and leaves an 'error [deploy] deploy log of run {runId} could not be written: ...' entry", async () => {
  const p = await newProject("Deploy");
  await call(API.diagram(p.id), "PUT", queueDiagram());
  await call(DEPLOY_API.settings(p.id), "PUT", { profile: "default", region: "us-east-1", reviewPlan: true, gcp: null });
  await call(DEPLOY_API.start(p.id), "POST", { kind: "deploy", account: ACCOUNT });
  type Status = { busy: boolean; run: { id: string; status: string } | null };
  const stopped = () =>
    until("the run to stop", async () => {
      const s = await call<Status>(DEPLOY_API.status(p.id));
      return s.run && s.run.status !== "running" && !s.busy ? s.run : null;
    });
  const review = await stopped();
  await Bun.sleep(300);

  const folder = join(p.folder, "deploy", "runs", review.id);
  const existingRunFiles: string[] = [];
  for (const name of await readdir(folder)) if ((await stat(join(folder, name))).isFile()) existingRunFiles.push(join(folder, name));
  for (const file of existingRunFiles) await chmod(file, 0o400);
  try {
    const from = output.length;
    await call(DEPLOY_API.approve(p.id, review.id), "POST", {});
    const done = await stopped();
    expect({ run: done.status }).toEqual({ run: "succeeded" });
    const prefix = `deploy log of run ${review.id} could not be written: `;
    const found = (await loggedAfterSettling(from, 1)).filter((e) => e.message.startsWith(prefix));
    expect({ entry: found[0] && { level: found[0].level, module: found[0].module } }).toEqual({ entry: { level: "error", module: "deploy" } });
  } finally {
    for (const file of existingRunFiles) await chmod(file, 0o600).catch(() => {});
  }
}, TIMEOUT);
