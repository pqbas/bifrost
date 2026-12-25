import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DataFromNewerVersion, ensureDataFormat, FORMAT_FILE, type Migration } from "../../../src/storage/format.js";

const dirs: string[] = [];
async function root(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "bifrost-format-"));
  dirs.push(dir);
  return dir;
}
afterEach(async () => {
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
});
const marker = async (dir: string) => (await Bun.file(join(dir, FORMAT_FILE)).json()) as { format: number };

describe("ensureDataFormat", () => {
  test("records the current format in a folder that has none", async () => {
    const dir = await root();
    expect(await ensureDataFormat(dir, { appVersion: "0.1.0" })).toEqual({ status: "created", format: 1 });
    expect((await marker(dir)).format).toBe(1);
    expect((await ensureDataFormat(dir, { appVersion: "0.1.0" })).status).toBe("current");
  });

  test("refuses a folder written by a newer version without touching it", async () => {
    const dir = await root();
    await writeFile(join(dir, FORMAT_FILE), JSON.stringify({ format: 3, writtenBy: "0.9.0", updatedAt: "x" }));
    await expect(ensureDataFormat(dir, { appVersion: "0.1.0" })).rejects.toBeInstanceOf(DataFromNewerVersion);
    expect((await marker(dir)).format).toBe(3);
  });

  test("backs up, then migrates an older folder one step at a time", async () => {
    const dir = await root();
    await mkdir(join(dir, "Shop"));
    await writeFile(join(dir, "Shop", "project.json"), JSON.stringify({ id: "p1", name: "Shop" }));
    await writeFile(join(dir, FORMAT_FILE), JSON.stringify({ format: 1, writtenBy: "0.1.0", updatedAt: "x" }));
    const ran: number[] = [];
    const step = (from: number): Migration => ({
      from,
      describe: `step ${from}`,
      run: async (_root, folders) => {
        ran.push(from);
        for (const f of folders) await writeFile(join(f, "project.json"), JSON.stringify({ id: "p1", name: "Shop", v: from + 1 }));
      },
    });
    const result = await ensureDataFormat(dir, { appVersion: "0.3.0", current: 3, migrations: [step(2), step(1)] });
    expect(ran).toEqual([1, 2]);
    expect((await marker(dir)).format).toBe(3);
    if (result.status !== "migrated") throw new Error("expected a migration");
    expect(await Bun.file(join(result.backup, "Shop", "project.json")).json()).toEqual({ id: "p1", name: "Shop" });
  });
});
