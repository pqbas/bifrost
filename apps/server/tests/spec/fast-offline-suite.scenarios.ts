// Black box: runs the repo's test commands from outside, with a fake terraform and a scratch temp folder.
// Not named *.test.ts on purpose: `bun test` must not discover it, or the full-suite scenarios would recurse.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";

const REPO = resolve(import.meta.dir, "../../../..");
const TARGET = "the Terraform of every Google block alone and every allowed wire alone passes terraform validate";
const CACHE = "bifrost-tf-plugin-cache";
// 13 Google blocks and 36 allowed wires, each validated alone.
const CASES = 49;
const SUITE_LIMIT_SECONDS = 180;

const FAKE = `#!/bin/sh
echo "$1" >> "$FAKE_TF_LOG"
case "$1" in
  init)
    mkdir -p "$TF_DATA_DIR" "$TF_PLUGIN_CACHE_DIR/fake-provider"
    echo provider > "$TF_PLUGIN_CACHE_DIR/fake-provider/bin"
    echo lock > .terraform.lock.hcl ;;
  validate)
    if [ -n "$FAKE_TF_FAIL" ]; then echo "Error: fake validate failure"; exit 1; fi
    echo "Success! The configuration is valid." ;;
  version) echo "Terraform v1.9.0" ;;
esac
exit 0
`;

let root = "";
let runs = 0;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "q-"));
  await mkdir(join(root, "bin"));
  for (const name of ["terraform", "tofu"]) {
    await writeFile(join(root, "bin", name), FAKE);
    await chmod(join(root, "bin", name), 0o755);
  }
});
afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

/** Runs a command at the repo root with its own temp folder and terraform call log. */
async function run(args: string[], extra: Record<string, string> = {}) {
  const dir = join(root, String(runs++));
  const temp = join(dir, "t");
  await mkdir(temp, { recursive: true });
  const log = join(dir, "terraform.log");
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^(BIFROST|TF|AWS|FAKE_TF)_|^(CLAUDECODE|AGENT|REPL_ID)$/.test(k)) env[k] = v;
  Object.assign(env, {
    PATH: `${join(root, "bin")}${delimiter}${process.env.PATH ?? ""}`,
    TMPDIR: temp,
    FAKE_TF_LOG: log,
    // Anything that leaves this machine hits a closed port.
    HTTP_PROXY: "http://127.0.0.1:9",
    HTTPS_PROXY: "http://127.0.0.1:9",
    NO_PROXY: "127.0.0.1,localhost",
    ...extra,
  });
  const started = performance.now();
  const proc = Bun.spawn([process.execPath, ...args], { cwd: REPO, env, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, exitCode] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  const calls = existsSync(log) ? (await readFile(log, "utf8")).split("\n").filter(Boolean) : [];
  return { dir, exitCode, out: stdout + stderr, seconds: (performance.now() - started) / 1000, calls, leftovers: (await readdir(temp)).sort() };
}

/** How the report says the slow Google test ended: passed, failed, skipped or missing. */
async function targetStatus(args: string[], extra: Record<string, string> = {}) {
  const report = join(root, `report-${runs}.xml`);
  const result = await run([...args, "--reporter=junit", `--reporter-outfile=${report}`], extra);
  const xml = existsSync(report) ? await readFile(report, "utf8") : "";
  const found = [...xml.matchAll(/<testcase name="([^"]*)"[^>]*?(?:\/>|>([\s\S]*?)<\/testcase>)/g)].find((m) => m[1] === TARGET);
  const body = found?.[2] ?? "";
  const status = !found ? "missing" : body.includes("<skipped") ? "skipped" : body.includes("<failure") ? "failed" : "passed";
  return { ...result, status };
}

const ONLY_TARGET = ["test", "-t", TARGET];
const withValidate = (extra: Record<string, string> = {}) => ({
  BIFROST_TF_VALIDATE: "1",
  BIFROST_TERRAFORM_BIN: join(root, "bin", "terraform"),
  ...extra,
});

describe("Google Terraform validation is opt-in", () => {
  test(`with terraform installed and BIFROST_TF_VALIDATE="true", "${TARGET}" is reported as "skipped"`, async () => {
    const { status } = await targetStatus(ONLY_TARGET, { BIFROST_TF_VALIDATE: "true", BIFROST_TERRAFORM_BIN: join(root, "bin", "terraform") });
    expect({ status }).toEqual({ status: "skipped" });
  }, 300_000);

  test(`with BIFROST_TF_VALIDATE=1, "${TARGET}" passes and runs terraform validate at least ${CASES} times (13 blocks + 36 wires)`, async () => {
    const { status, calls } = await targetStatus(ONLY_TARGET, withValidate());
    const validates = calls.filter((c) => c === "validate").length;
    expect({ status, validatedAllCases: validates >= CASES ? true : `only ${validates}` }).toEqual({ status: "passed", validatedAllCases: true });
  }, 900_000);

  test(`with BIFROST_TF_VALIDATE=1 and a failing terraform validate, the test fails and the temp folder holds at most "${CACHE}"`, async () => {
    const { status, leftovers } = await targetStatus(ONLY_TARGET, withValidate({ FAKE_TF_FAIL: "1" }));
    expect({ status, extraInTemp: leftovers.filter((f) => f !== CACHE) }).toEqual({ status: "failed", extraInTemp: [] });
  }, 900_000);

  test(`"bun run test:terraform" runs "${TARGET}" and reports it as "passed"`, async () => {
    const { status } = await targetStatus(["run", "test:terraform"], { BIFROST_TERRAFORM_BIN: join(root, "bin", "terraform") });
    expect({ status }).toEqual({ status: "passed" });
  }, 900_000);
});

describe("the default bun test, offline with terraform and tofu on PATH", () => {
  let suite: Awaited<ReturnType<typeof run>>;
  beforeAll(async () => {
    suite = await run(["test"]);
  }, 900_000);

  test("without BIFROST_TF_VALIDATE, bun test runs terraform or tofu 0 times (calls is [])", () => {
    // `version` only detects the tool; init, validate and the rest are real work.
    expect({ calls: suite.calls.filter((c) => !/^-{0,2}version$/.test(c)) }).toEqual({ calls: [] });
  });

  test("without BIFROST_TF_VALIDATE and without internet, bun test exits with code 0 and no failed tests", () => {
    const failed = suite.out.split("\n").filter((l) => l.startsWith("(fail)")).slice(0, 10);
    expect({ exitCode: suite.exitCode, failed }).toEqual({ exitCode: 0, failed: [] });
  });

  test("after bun test finishes, the system temp folder has no new entries (leftovers is [])", () => {
    expect({ leftovers: suite.leftovers.slice(0, 20) }).toEqual({ leftovers: [] });
  });

  test(`without BIFROST_TF_VALIDATE, bun test takes at most ${SUITE_LIMIT_SECONDS} seconds`, () => {
    const seconds = Math.round(suite.seconds);
    expect({ seconds: seconds <= SUITE_LIMIT_SECONDS ? "within limit" : seconds }).toEqual({ seconds: "within limit" });
  });
});
