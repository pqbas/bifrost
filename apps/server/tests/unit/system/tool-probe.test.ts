import { expect, test } from "bun:test";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PathToolProbe } from "#server/features/system/adapters/tool-probe.js";

test("a tool that writes over 1 MB to stderr is still reported with its version", async () => {
  const dir = await mkdtemp(join(tmpdir(), "bifrost-tool-probe-"));
  try {
    const tool = join(dir, "noisy");
    await writeFile(tool, "#!/bin/sh\nhead -c 2000000 /dev/zero >&2\necho 'noisy 1.2.3'\n");
    await chmod(tool, 0o755);
    const startedAt = performance.now();
    expect(await new PathToolProbe().find(tool)).toEqual({ path: tool, version: "noisy 1.2.3" });
    expect(performance.now() - startedAt).toBeLessThan(3000);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
