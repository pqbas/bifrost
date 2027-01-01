import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { chmod, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GcloudCli, GcloudSecrets, type Fetch } from "../../../../src/features/deploy/google/adapters/gcloud-cli.js";
import { DomainError } from "../../../../src/shared/errors.js";

const TOKEN = "ya29.test-token";
const KEY = "sk-live-do-not-leak";
const TARGET = { project: "shop-dev", region: "us-central1" };

let dir = "";
const script = async (name: string, body: string): Promise<string> => {
  const path = join(dir, name);
  await Bun.write(path, `#!/bin/sh\n${body}\n`);
  await chmod(path, 0o755);
  return path;
};
let signedIn = "";

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "bifrost-gcloud-"));
  signedIn = await script("signed-in", `echo ${TOKEN}`);
});
afterAll(() => rm(dir, { recursive: true, force: true }));

const json = (body: unknown, status = 200): Response => Response.json(body, { status });
const disabled = (): Response => json({ error: { code: 403, details: [{ reason: "SERVICE_DISABLED" }] } }, 403);

/** Answers the account, and `project` for everything about projects. */
const google =
  (project: (url: string, init: RequestInit) => Response): Fetch =>
  async (url, init) =>
    url.includes("userinfo") ? json({ email: "ana@example.com" }) : project(url, init);

const failure = async (work: Promise<unknown>): Promise<DomainError> => {
  const err = await work.then(
    () => null,
    (e: unknown) => e,
  );
  if (!(err instanceof DomainError)) throw new Error(`expected a DomainError, got ${String(err)}`);
  expect(err.message).not.toContain(TOKEN);
  return err;
};
const codeOf = async (work: Promise<unknown>): Promise<string | undefined> => (await failure(work)).code;

describe("Google login through gcloud", () => {
  test("lists the active projects of every page, sorted by id", async () => {
    const pages = google((url) =>
      url.includes("pageToken=2")
        ? json({ projects: [{ projectId: "a-first", displayName: "First", state: "ACTIVE" }] })
        : json({ projects: [{ projectId: "z-last", state: "ACTIVE" }, { projectId: "old", state: "DELETE_REQUESTED" }], nextPageToken: "2" }),
    );
    expect(await new GcloudCli(signedIn, pages).projects()).toEqual({
      account: "ana@example.com",
      projects: [
        { id: "a-first", name: "First" },
        { id: "z-last", name: "z-last" },
      ],
    });
  });

  test("checks the tool, then the login, then the target, then the access", async () => {
    const ok = google(() => json({ state: "ACTIVE" }));
    expect(await codeOf(new GcloudCli(join(dir, "nope"), ok).identity(null))).toBe("gcloud_missing");
    expect(await codeOf(new GcloudCli(await script("logged-out", "echo 'ERROR: no credentials' >&2; exit 1"), ok).identity(null))).toBe("gcloud_login_required");
    expect(await codeOf(new GcloudCli(signedIn, ok).identity(null))).toBe("gcp_target_missing");
    expect(await codeOf(new GcloudCli(signedIn, google(() => json({}, 403))).identity(TARGET))).toBe("gcp_project_inaccessible");
    expect(await codeOf(new GcloudCli(signedIn, google(() => json({}, 404))).identity(TARGET))).toBe("gcp_project_inaccessible");
    expect(await codeOf(new GcloudCli(signedIn, google(() => json({ state: "DELETE_REQUESTED" }))).identity(TARGET))).toBe("gcp_project_inaccessible");
    expect(await new GcloudCli(signedIn, ok).identity(TARGET)).toEqual({ account: "ana@example.com", ...TARGET });
  });

  test("a problem of the network or of Google is not reported as a problem of the account", async () => {
    expect(await codeOf(new GcloudCli(signedIn, google(() => json({}, 500))).identity(TARGET))).toBe("gcp_check_failed");
    expect(await codeOf(new GcloudCli(signedIn, async () => Promise.reject(new Error(`boom ${TOKEN}`))).identity(TARGET))).toBe("gcp_check_failed");
    expect(await codeOf(new GcloudCli(signedIn, async () => json({}, 401)).identity(TARGET))).toBe("gcloud_login_required");
    expect(await codeOf(new GcloudCli(await script("offline", "echo 'Unable to find the server at oauth2.googleapis.com' >&2; exit 1")).identity(TARGET))).toBe("gcp_check_failed");
  });

  test("a project with Resource Manager off is accessible, because the deploy turns it on", async () => {
    const asked: Array<string | null> = [];
    const off = google((_, init) => {
      asked.push(new Headers(init.headers).get("x-goog-user-project"));
      return disabled();
    });
    expect(await new GcloudCli(signedIn, off).identity(TARGET)).toMatchObject(TARGET);
    expect(asked).toEqual([null, "shop-dev"]);
    const foreign = google((_, init) => (new Headers(init.headers).has("x-goog-user-project") ? json({ error: { details: [{ reason: "USER_PROJECT_DENIED" }] } }, 403) : disabled()));
    expect(await codeOf(new GcloudCli(signedIn, foreign).identity(TARGET))).toBe("gcp_project_inaccessible");
  });
});

describe("billing of a project", () => {
  const check = (fetch: Fetch, binary = signedIn): Promise<string> => new GcloudCli(binary, fetch).billing(TARGET.project);

  test.each<[string, () => Response, string]>([
    ["enabled", () => json({ billingEnabled: true }), "active"],
    ["disabled", () => json({ billingEnabled: false }), "missing"],
    ["omitted for this project", () => json({ projectId: "shop-dev" }), "missing"],
    ["omitted for another project", () => json({ projectId: "other" }), "unchecked"],
    ["not a boolean", () => json({ projectId: "shop-dev", billingEnabled: "false" }), "unchecked"],
    ["not JSON", () => new Response("<html>"), "unchecked"],
    ...[401, 403, 404, 429, 500].map((status): [string, () => Response, string] => [`status ${status}`, () => json({ billingEnabled: false }, status), "unchecked"]),
  ])("%s", async (_, answer, expected) => {
    expect(await check(async () => answer())).toBe(expected);
  });

  test("without gcloud or a login it is unchecked", async () => {
    const missing: Fetch = async () => json({ billingEnabled: false });
    expect(await check(missing, join(dir, "nope"))).toBe("unchecked");
    expect(await check(missing, await script("no-login", "exit 1"))).toBe("unchecked");
  });

  test("with the API off, asks once more on behalf of the project and that answer decides", async () => {
    for (const [second, expected] of [[() => json({ billingEnabled: false }), "missing"], [disabled, "unchecked"]] as const) {
      const asked: Array<string | null> = [];
      expect(await check(async (_, init) => (asked.push(new Headers(init.headers).get("x-goog-user-project")) === 1 ? disabled() : second()))).toBe(expected);
      expect(asked).toEqual([null, "shop-dev"]);
    }
  });

  test("gives Google 15 seconds", async () => {
    using timeout = spyOn(AbortSignal, "timeout");
    expect(await check(async () => Promise.reject(new DOMException("timed out", "TimeoutError")))).toBe("unchecked");
    expect(timeout.mock.calls).toEqual([[15_000]]);
  });

  test("the token is never in the result or the console", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((method) => spyOn(console, method).mockImplementation(() => undefined));
    const results = [await check(async () => json({ billingEnabled: true })), await check(async () => json({ error: TOKEN }, 403)), await check(async () => Promise.reject(new Error(TOKEN)))];
    const printed = spies.flatMap((spy) => spy.mock.calls);
    for (const spy of spies) spy.mockRestore();
    expect(results).toEqual(["active", "unchecked", "unchecked"]);
    expect(printed).toEqual([]);
  });
});

describe("storing a key in Secret Manager", () => {
  test("the key goes only through stdin and the token only through the environment", async () => {
    const bin = await script("store", `if [ "$1" = auth ]; then echo ${TOKEN}; exit 0; fi\nprintf '%s' "$*" > "${dir}/args"\ncat > "${dir}/stdin"\nprintf '%s' "$CLOUDSDK_AUTH_ACCESS_TOKEN" > "${dir}/token"`);
    await new GcloudSecrets(bin).put(TARGET, "projects/1/secrets/shop-openai", KEY);
    expect(await readFile(join(dir, "args"), "utf8")).toBe("secrets versions add shop-openai --project=shop-dev --data-file=- --quiet");
    expect(await readFile(join(dir, "stdin"), "utf8")).toBe(KEY);
    expect(await readFile(join(dir, "token"), "utf8")).toBe(TOKEN);
  });

  test("an error never repeats the key", async () => {
    const bin = await script("refuse", `if [ "$1" = auth ]; then echo ${TOKEN}; exit 0; fi\ncat >&2; exit 1`);
    const err = await failure(new GcloudSecrets(bin).put(TARGET, "shop-openai", KEY));
    expect(err.message).toBe("Could not store the key in Google Secret Manager: gcloud exited with code 1.");
  });
});
