import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parsePathProbe } from "../../../src/features/system/adapters/tool-path.js";

const LAUNCHD_PATH = "/usr/bin:/bin:/usr/sbin:/sbin";
const toolPathModule = resolve(import.meta.dir, "../../../src/features/system/adapters/tool-path.ts");
const probeModule = resolve(import.meta.dir, "../../../src/features/system/adapters/tool-probe.ts");

let root: string;
let home: string;
let shellOnlyDir: string;
let lateDir: string;
let fakeShell: string;
let probeScript: string;

async function executable(path: string, body: string): Promise<void> {
  await writeFile(path, body);
  await chmod(path, 0o755);
}

const fakeTool = (name: string): string => `#!/bin/sh\necho "${name} fake 1.0"\n`;

interface ProbeReport {
  path: string;
  terraform: string | null;
  aws: string | null;
  gh: string | null;
  ghAfterRefresh: string | null;
  spawnedTerraform: string;
  grandchildPath: string;
}

async function runInLaunchdEnv(extra: Record<string, string>): Promise<ProbeReport> {
  const proc = Bun.spawn([process.execPath, probeScript], {
    env: { HOME: home, USER: process.env.USER ?? "nobody", PATH: LAUNCHD_PATH, ...extra },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  if (code !== 0) throw new Error(`probe failed (${code}): ${err}`);
  return JSON.parse(out) as ProbeReport;
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "bifrost-tool-path-"));
  home = join(root, "home");
  shellOnlyDir = join(root, "shell-only-bin");
  lateDir = join(root, "installed-later");
  await mkdir(join(home, ".local/bin"), { recursive: true });
  await mkdir(shellOnlyDir, { recursive: true });
  await mkdir(lateDir, { recursive: true });
  await executable(join(shellOnlyDir, "terraform"), fakeTool("terraform"));
  await executable(join(home, ".local/bin/aws"), fakeTool("aws"));
  await executable(join(lateDir, "gh"), fakeTool("gh"));

  fakeShell = join(root, "fake-zsh");
  await executable(
    fakeShell,
    [
      "#!/bin/sh",
      "for last; do :; done",
      'echo "Welcome banner with $PATH noise"',
      `PATH="${shellOnlyDir}:$PATH"`,
      `if [ -f "$HOME/.late" ]; then PATH="$(cat "$HOME/.late"):$PATH"; fi`,
      "export PATH",
      'exec /bin/sh -c "$last"',
      "",
    ].join("\n"),
  );

  probeScript = join(root, "probe.ts");
  await writeFile(
    probeScript,
    `
import { writeFileSync } from "node:fs";
import { widenPath, whichTool } from ${JSON.stringify(toolPathModule)};
import { PathToolProbe } from ${JSON.stringify(probeModule)};
await widenPath();
const probe = new PathToolProbe({ rescanPathOnRefresh: true });
const terraform = (await probe.find("terraform"))?.path ?? null;
const aws = (await probe.find("aws"))?.path ?? null;
const gh = (await probe.find("gh"))?.path ?? null;
writeFileSync(process.env.HOME + "/.late", ${JSON.stringify(lateDir)});
await probe.refresh();
const ghAfterRefresh = (await probe.find("gh"))?.path ?? null;
const spawned = Bun.spawnSync(["terraform"], { env: process.env, stdout: "pipe" }).stdout.toString().trim();
const grandchild = Bun.spawnSync(["/bin/sh", "-c", "printf %s \\"$PATH\\""], { env: process.env, stdout: "pipe" }).stdout.toString();
console.log(JSON.stringify({ path: process.env.PATH, terraform, aws, gh, ghAfterRefresh, spawnedTerraform: spawned, grandchildPath: grandchild, which: whichTool("aws") }));
`,
  );
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("tool PATH for apps opened from Finder or the Dock", () => {
  test("finds tools from the login shell PATH and from ~/.local/bin under launchd's minimal environment", async () => {
    const report = await runInLaunchdEnv({ SHELL: fakeShell });
    expect(report.terraform).toBe(join(shellOnlyDir, "terraform"));
    expect(report.aws).toBe(join(home, ".local/bin/aws"));
    expect(report.spawnedTerraform).toBe("terraform fake 1.0");
    expect(report.grandchildPath.split(":")).toContain(shellOnlyDir);
    expect(report.grandchildPath.split(":")).toContain(join(home, ".local/bin"));
  });

  test("a tool installed after launch is found when the check runs again", async () => {
    await rm(join(home, ".late"), { force: true });
    const report = await runInLaunchdEnv({ SHELL: fakeShell });
    expect(report.gh).toBeNull();
    expect(report.ghAfterRefresh).toBe(join(lateDir, "gh"));
  });

  test("without SHELL it still widens PATH with the usual install folders", async () => {
    await rm(join(home, ".late"), { force: true });
    const report = await runInLaunchdEnv({});
    expect(report.aws).toBe(join(home, ".local/bin/aws"));
    expect(report.path.split(":")).toEqual(expect.arrayContaining(LAUNCHD_PATH.split(":")));
  });

  test("reads PATH between the markers even when the shell prints banners", () => {
    expect(parsePathProbe("motd $PATH\n__BIFROST_PATH_BEGIN__/a:/b__BIFROST_PATH_END__")).toEqual(["/a", "/b"]);
    expect(parsePathProbe("__BIFROST_PATH_BEGIN__")).toEqual([]);
  });
});
