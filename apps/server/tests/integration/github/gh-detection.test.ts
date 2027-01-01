import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GITHUB_API, type ErrorResponse, type GitHubStatusResponse } from "@bifrost/shared";
import { GhCli } from "../../../src/features/github/adapters/gh-cli.js";
import { setup } from "./helpers.js";

let dir = "";
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "bifrost-gh-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function stubGh(script: string): Promise<string> {
  const bin = join(dir, "gh");
  await writeFile(bin, `#!/bin/sh\n${script}\n`);
  await chmod(bin, 0o755);
  return bin;
}

describe("gh detection", () => {
  test("a missing gh binary reads as missing", async () => {
    expect(await new GhCli(join(dir, "nope", "gh")).account()).toMatchObject({ state: "missing", login: null });
  });

  test("gh without a session reads as logged out", async () => {
    const bin = await stubGh('case "$1" in --version) echo "gh version 2";; auth) echo "You are not logged into any GitHub hosts" >&2; exit 1;; *) exit 1;; esac');
    expect(await new GhCli(bin).account()).toMatchObject({ state: "logged-out", login: null });
  });

  test("gh with a session reads the login", async () => {
    const bin = await stubGh('case "$1" in --version) echo "gh version 2";; auth) exit 0;; api) echo "octo-dev";; *) exit 1;; esac');
    expect(await new GhCli(bin).account()).toEqual({ state: "ready", login: "octo-dev", detail: null });
  });

  test("the API explains a missing or logged-out gh and refuses to publish", async () => {
    const ctx = await setup(dir);
    ctx.host.state = "missing";
    const missing = (await (await ctx.app.request(GITHUB_API.status(ctx.project.id))).json()) as GitHubStatusResponse;
    expect(missing.account).toMatchObject({ state: "missing", login: null });
    expect(missing.repo).toBeNull();
    const refused = await ctx.publish();
    expect(refused.status).toBe(503);
    expect(((await refused.json()) as ErrorResponse).error).toContain("gh");
    expect(await Bun.file(join(ctx.project.folder, ".git", "HEAD")).exists()).toBe(false);

    ctx.host.state = "logged-out";
    const loggedOut = (await (await ctx.app.request(GITHUB_API.status(ctx.project.id))).json()) as GitHubStatusResponse;
    expect(loggedOut.account.state).toBe("logged-out");
    expect((await ctx.app.request(GITHUB_API.owners(ctx.project.id))).status).toBe(503);
  });
});
