import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmod, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GoogleCloudSqlPasswords, type GoogleCloudSqlOptions } from "../../../../src/features/deploy/google/adapters/google-cloud-sql.js";
import type { SqlPasswordPlace } from "../../../../src/features/deploy/google/domain/ports.js";

const TOKEN = "ya29.test-token";
const PASSWORD = "Zk3PasswordThatMustNeverLeak1234";
const IN_BASE64 = Buffer.from(PASSWORD).toString("base64");
const VERSION = "projects/42/secrets/shop-db--password/versions/3";
const LABEL = 'Cloud SQL "Orders" password';

interface Call {
  method: string;
  url: string;
  body: unknown;
}

let dir = "";
let gcloud = "";
let slowGcloud = "";

const script = async (name: string, body: string): Promise<string> => {
  const path = join(dir, name);
  await Bun.write(path, `#!/bin/sh\n${body}\n`);
  await chmod(path, 0o755);
  return path;
};

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "bifrost-cloud-sql-"));
  gcloud = await script("gcloud", `echo "$@" >> "${join(dir, "seen")}"\nenv >> "${join(dir, "seen")}"\necho ${TOKEN}`);
  slowGcloud = await script("slow-gcloud", "exec sleep 5");
});
afterAll(() => rm(dir, { recursive: true, force: true }));

const json = (body: unknown, status = 200): Response => Response.json(body, { status });
const refused = (status: number, message: string, extra: Record<string, unknown> = {}): Response => json({ error: { code: status, message, ...extra } }, status);
const place = (signal = new AbortController().signal): SqlPasswordPlace => ({ target: { project: "shop-dev", region: "us-central1" }, projectId: "p1", label: LABEL, signal });

function fakeGoogle(answer: (call: Call, index: number) => Response | Promise<Response>, options: Partial<GoogleCloudSqlOptions> = {}, binary = gcloud) {
  const calls: Call[] = [];
  const passwords = new GoogleCloudSqlPasswords(binary, {
    pollMs: 1,
    ...options,
    fetch: async (url, init) => {
      const headers = new Headers(init.headers);
      expect(url).toStartWith("https://");
      expect(url).not.toContain(PASSWORD);
      expect(headers.get("authorization")).toBe(`Bearer ${TOKEN}`);
      expect(headers.get("x-goog-user-project")).toBe("shop-dev");
      expect(init.redirect).toBe("error");
      const call = { method: init.method ?? "", url, body: typeof init.body === "string" ? JSON.parse(init.body) : null };
      calls.push(call);
      return answer(call, calls.length - 1);
    },
  });
  return { passwords, calls };
}

async function messageOf(work: Promise<unknown>): Promise<string> {
  const err = await work.then(
    () => null,
    (e: unknown) => e,
  );
  if (!(err instanceof Error)) throw new Error("expected a failure");
  for (const secret of [PASSWORD, IN_BASE64, TOKEN]) expect(err.message).not.toContain(secret);
  return err.message;
}

describe("Cloud SQL secret in Google", () => {
  const read = (answer: Parameters<typeof fakeGoogle>[0]) => fakeGoogle(answer).passwords.read(place(), "shop-db--password");

  test("without an enabled latest version there is no password", async () => {
    expect(await read(() => refused(404, "not found"))).toBeNull();
    expect(await read(() => json({ name: VERSION, state: "DISABLED" }))).toBeNull();
    expect(await read(() => json({ name: VERSION, state: "DESTROYED" }))).toBeNull();
    expect(await read((_c, i) => (i === 0 ? json({ name: VERSION, state: "ENABLED" }) : refused(400, "destroyed", { status: "FAILED_PRECONDITION" })))).toBeNull();
  });

  test("reads the value of exactly the version it checked", async () => {
    const { passwords, calls } = fakeGoogle((_c, i) => (i === 0 ? json({ name: VERSION, state: "ENABLED" }) : json({ payload: { data: IN_BASE64 } })));
    expect(await passwords.read(place(), "shop-db--password")).toBe(PASSWORD);
    expect(calls.map((c) => c.url)).toEqual([
      "https://secretmanager.googleapis.com/v1/projects/shop-dev/secrets/shop-db--password/versions/latest",
      `https://secretmanager.googleapis.com/v1/${VERSION}:access`,
    ]);
  });

  test("any other problem is a failure and never an empty secret", async () => {
    const prefix = `Could not read the ${LABEL} from Google Secret Manager: `;
    expect(await messageOf(read(() => refused(403, "Permission denied.")))).toBe(`${prefix}Permission denied.`);
    expect(await messageOf(read(() => refused(500, `echo ${TOKEN}`)))).toBe(`${prefix}HTTP status 500.`);
    expect(await messageOf(read(() => new Response("not json")))).toBe(`${prefix}Google gave an unexpected answer.`);
    expect(await messageOf(read(() => Promise.reject(new Error(`boom ${TOKEN}`))))).toBe(`${prefix}could not connect to Google.`);
  });

  test("stores the value in the body only", async () => {
    const { passwords, calls } = fakeGoogle(() => json({ name: VERSION }));
    await passwords.store(place(), "shop-db--password", PASSWORD);
    expect(calls).toEqual([
      { method: "POST", url: "https://secretmanager.googleapis.com/v1/projects/shop-dev/secrets/shop-db--password:addVersion", body: { payload: { data: IN_BASE64 } } },
    ]);
    expect(await readFile(join(dir, "seen"), "utf8")).not.toContain(PASSWORD);
  });

  test("an answer that repeats the password is not shown", async () => {
    for (const secret of [PASSWORD, IN_BASE64])
      expect(await messageOf(fakeGoogle(() => refused(400, `bad value ${secret}`)).passwords.store(place(), "s", PASSWORD))).toBe(
        `Could not store the ${LABEL} in Google Secret Manager: HTTP status 400.`,
      );
  });
});

describe("Cloud SQL user in Google", () => {
  const PREFIX = `Could not set the ${LABEL} for user app_user: `;
  const set = (google: ReturnType<typeof fakeGoogle>, signal?: AbortSignal) => google.passwords.setUser(place(signal), "shop-db", "app_user", PASSWORD);
  const USERS = "https://sqladmin.googleapis.com/v1/projects/shop-dev/instances/shop-db/users";

  test("creates the user, or changes the one that exists, and waits for the confirmation", async () => {
    for (const [items, method, url] of [
      [[], "POST", USERS],
      [[{ name: "app_user" }], "PUT", `${USERS}?name=app_user`],
    ] as const) {
      const google = fakeGoogle((call, i) => (call.url === USERS && call.method === "GET" ? json({ items }) : json({ name: "op-1", status: i < 3 ? "RUNNING" : "DONE" })));
      await set(google);
      expect(google.calls[1]).toEqual({ method, url, body: { name: "app_user", password: PASSWORD } });
      expect(google.calls.slice(2).map((c) => c.url)).toEqual(Array(2).fill("https://sqladmin.googleapis.com/v1/projects/shop-dev/operations/op-1"));
    }
  });

  test("tries again while another operation is in progress", async () => {
    let busy = 2;
    const google = fakeGoogle((call) => {
      if (call.method === "GET") return json({});
      return busy-- > 0 ? refused(409, "Another operation was already in progress.", { errors: [{ reason: "operationInProgress" }] }) : json({ name: "op-1", status: "DONE" });
    });
    await set(google);
    expect(google.calls.filter((c) => c.method === "POST")).toHaveLength(3);
  });

  test("an operation that ends with an error fails without repeating the password", async () => {
    const ending = (message: string) => fakeGoogle((call) => (call.method === "GET" ? json({}) : json({ name: "op", status: "DONE", error: { errors: [{ message }] } })));
    expect(await messageOf(set(ending("The instance is stopped.")))).toBe(`${PREFIX}The instance is stopped.`);
    expect(await messageOf(set(ending(`weak ${PASSWORD}`)))).toBe(`${PREFIX}HTTP status 200.`);
  });

  test("gives up when the time is over, also while waiting for the token", async () => {
    const never = () => fakeGoogle((call) => (call.url === USERS && call.method === "GET" ? json({}) : json({ name: "op", status: "RUNNING" })), { userTimeoutMs: 300 });
    expect(await messageOf(set(never()))).toBe(`${PREFIX}Google did not confirm the change after 2 minutes.`);
    const silent = fakeGoogle(() => new Promise<Response>(() => undefined), { secretTimeoutMs: 50 }, slowGcloud);
    expect(await messageOf(silent.passwords.read(place(), "s"))).toBe(`Could not read the ${LABEL} from Google Secret Manager: no answer from Google after 30 seconds.`);
  });

  test("a cancellation stops the wait and is not a timeout", async () => {
    const abort = new AbortController();
    const google = fakeGoogle(() => {
      abort.abort();
      return new Promise<Response>(() => undefined);
    });
    expect(await messageOf(set(google, abort.signal))).not.toContain("Google did not confirm");
    expect(google.calls).toHaveLength(1);
  });
});
