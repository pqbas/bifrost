import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../../../src/config.js";
import { EnvFileKeyStore } from "../../../src/features/service-keys/adapters/env-file-store.js";
import type { KeyRef } from "../../../src/features/service-keys/domain/model.js";
import { InvalidInput, InvalidState } from "../../../src/shared/errors.js";

let dir = "";
let keysDir = "";
let store: EnvFileKeyStore;
const ref: KeyRef = { projectId: "p1", nodeId: "n1", service: "openai" };
const other: KeyRef = { projectId: "p1", nodeId: "n2", service: "stripe" };
const modeOf = async (path: string): Promise<number> => (await stat(path)).mode & 0o777;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "bifrost-keys-"));
  keysDir = join(dir, "support", "keys");
  store = new EnvFileKeyStore(keysDir);
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("keys folder", () => {
  test("lives in the support folder, not in the projects folder", () => {
    const config = loadConfig({ BIFROST_APP_SUPPORT_DIR: join(dir, "support"), BIFROST_PROJECTS_DIR: join(dir, "projects") });
    expect(config.keysDir).toBe(keysDir);
  });

  test("saves and replaces keys in one owner-only .env per project", async () => {
    expect(await store.has(ref)).toBe(false);
    await store.write(ref, "sk-one");
    await store.write(other, "sk-two");
    await store.write({ ...ref, projectId: "p2" }, "sk-p2");
    await store.write(ref, "sk-three");
    expect(await store.read(ref)).toBe("sk-three");
    expect(await store.read(other)).toBe("sk-two");
    expect((await readdir(keysDir)).sort()).toEqual(["p1.env", "p2.env"]);
    expect(await readFile(join(keysDir, "p1.env"), "utf8")).toContain("\nOPENAI_API_KEY=sk-three\n");
    expect(await modeOf(join(keysDir, "p1.env"))).toBe(0o600);
    expect(await modeOf(keysDir)).toBe(0o700);
  });

  test("tightens loose permissions on the next save", async () => {
    await mkdir(keysDir, { recursive: true });
    await chmod(keysDir, 0o755);
    await writeFile(join(keysDir, "p1.env"), "", { mode: 0o644 });
    await store.write(ref, "sk-one");
    expect(await modeOf(keysDir)).toBe(0o700);
    expect(await modeOf(join(keysDir, "p1.env"))).toBe(0o600);
  });

  test("a key only answers for the service it was saved for", async () => {
    await store.write(ref, "sk-one");
    expect(await store.read({ ...ref, service: "stripe" })).toBeNull();
  });

  test("writes at the same time don't lose keys", async () => {
    await Promise.all([store.write(ref, "sk-one"), store.write(other, "sk-two")]);
    expect([await store.read(ref), await store.read(other)]).toEqual(["sk-one", "sk-two"]);
  });

  test("pruning keeps the other keys and deletes the file with the last one", async () => {
    await store.write(ref, "sk-one");
    await store.write(other, "sk-two");
    await store.prune("p1", (k) => k.nodeId === "n1");
    expect(await readFile(join(keysDir, "p1.env"), "utf8")).not.toContain("sk-one");
    expect(await store.read(other)).toBe("sk-two");
    await store.prune("p1", (k) => k.nodeId === "n2");
    expect(await readdir(keysDir)).toEqual([]);
  });

  test("forgetting a project deletes only its file", async () => {
    await store.write(ref, "sk-one");
    await store.write({ ...ref, projectId: "p2" }, "sk-p2");
    await store.forget("p1");
    await store.forget("never-saved");
    expect(await readdir(keysDir)).toEqual(["p2.env"]);
  });

  test("refuses symlinks, damaged files and ids that leave the folder", async () => {
    await mkdir(keysDir, { recursive: true });
    await writeFile(join(dir, "elsewhere.env"), "");
    await symlink(join(dir, "elsewhere.env"), join(keysDir, "p1.env"));
    await expect(store.has(ref)).rejects.toThrow(InvalidState);
    await writeFile(join(keysDir, "p2.env"), '# block=n1 service=openai\nOPENAI_API_KEY="sk-secret');
    await expect(store.has({ ...ref, projectId: "p2" })).rejects.toThrow("is damaged");
    await expect(store.has({ ...ref, projectId: "../p" })).rejects.toThrow(InvalidInput);
  });
});
