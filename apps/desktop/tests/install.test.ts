import { afterEach, describe, expect, test } from "bun:test";
import { link, mkdtemp, readdir, readlink, rm, stat, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { currentVersion, fileSha256, installVersion, removeOldVersions } from "../cli/install.js";
import { appPaths } from "../cli/paths.js";
import { compareVersionIds } from "../cli/versions.js";

const dirs: string[] = [];
async function scratch() {
  const dir = await mkdtemp(join(tmpdir(), "bifrost-install-"));
  dirs.push(dir);
  const source = join(dir, "bifrost-src");
  await writeFile(source, "#!/bin/sh\necho hi\n");
  return { paths: appPaths({ BIFROST_APP_SUPPORT_DIR: join(dir, "support") }), source };
}
afterEach(async () => {
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
});

describe("version ids", () => {
  test("order by semver, then build stamp, dev first", () => {
    const sorted = ["0.2.0-20260101T000000", "0.1.0-20261224T153000", "0.1.0-dev", "0.1.0-20261224T090000", "0.10.0-20250101T000000"].sort(compareVersionIds);
    expect(sorted).toEqual(["0.1.0-dev", "0.1.0-20261224T090000", "0.1.0-20261224T153000", "0.2.0-20260101T000000", "0.10.0-20250101T000000"]);
  });
});

describe("installVersion", () => {
  test("copies the binary into Versions/<id> and points Current at it", async () => {
    const { paths, source } = await scratch();
    const result = await installVersion(paths, source, "0.1.0-20261224T100000");
    expect(result.copied).toBe(true);
    expect(await readlink(paths.current)).toBe("Versions/0.1.0-20261224T100000");
    expect(await Bun.file(paths.currentBin).text()).toContain("echo hi");
    expect(await currentVersion(paths)).toBe("0.1.0-20261224T100000");
  });

  test("reinstalling the same version copies nothing; a new one swaps Current and remembers the previous", async () => {
    const { paths, source } = await scratch();
    await installVersion(paths, source, "0.1.0-20261224T100000");
    expect((await installVersion(paths, source, "0.1.0-20261224T100000")).copied).toBe(false);
    const next = await installVersion(paths, source, "0.1.1-20261225T100000");
    expect(next.previous).toBe("0.1.0-20261224T100000");
    expect(await currentVersion(paths)).toBe("0.1.1-20261225T100000");
  });

  test("a corrupt or different binary of the same size is replaced, by rename, without touching the running inode", async () => {
    const { paths, source } = await scratch();
    const id = "0.1.0-20261224T100000";
    await installVersion(paths, source, id);
    const original = await Bun.file(source).text();
    const corrupt = original.replace("hi", "XX");
    expect(corrupt.length).toBe(original.length);
    await writeFile(paths.currentBin, corrupt);
    // A hard link stands in for the inode a running server keeps open.
    const running = join(paths.support, "running-inode");
    await link(join(paths.versionsDir, id, "bifrost"), running);
    const result = await installVersion(paths, source, id);
    expect(result.copied).toBe(true);
    expect(await Bun.file(paths.currentBin).text()).toBe(original);
    expect(await fileSha256(paths.currentBin)).toBe(await fileSha256(source));
    expect(await Bun.file(running).text()).toBe(corrupt);
    expect((await stat(paths.currentBin)).mode & 0o777).toBe(0o755);
    expect((await readdir(join(paths.versionsDir, id))).filter((n) => n.includes(".tmp-"))).toEqual([]);
    expect((await installVersion(paths, source, id)).copied).toBe(false);
  });

  test("the version a running server uses is never removed while installing newer ones", async () => {
    const { paths, source } = await scratch();
    const running = "0.1.0-20260101T000000";
    await installVersion(paths, source, running);
    for (const id of ["0.1.0-20260201T000000", "0.1.0-20260301T000000", "0.1.0-20260401T000000", "0.1.0-20260501T000000", "0.1.0-20260601T000000"]) {
      await installVersion(paths, source, id, [running]);
    }
    expect(await readdir(paths.versionsDir)).toContain(running);
    expect(await currentVersion(paths)).toBe("0.1.0-20260601T000000");
  });

  test("keeps the newest versions plus the protected ones", async () => {
    const { paths } = await scratch();
    const ids = ["0.1.0-20260101T000000", "0.1.0-20260201T000000", "0.1.0-20260301T000000", "0.1.0-20260401T000000", "0.1.0-20260501T000000"];
    for (const id of ids) await mkdir(join(paths.versionsDir, id), { recursive: true });
    const removed = await removeOldVersions(paths, ["0.1.0-20260101T000000"], 2);
    expect(removed.sort()).toEqual(["0.1.0-20260201T000000", "0.1.0-20260301T000000"]);
    expect((await readdir(paths.versionsDir)).sort()).toEqual(["0.1.0-20260101T000000", "0.1.0-20260401T000000", "0.1.0-20260501T000000"]);
  });
});
