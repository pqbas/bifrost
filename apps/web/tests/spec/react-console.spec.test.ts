import { describe, expect, test } from "bun:test";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../../../..");

/** Runs the navigation test in its own process, with one fault injected (or none). */
async function runNavigation(fault: string, env: Record<string, string> = {}) {
  const proc = Bun.spawn(
    [process.execPath, "test", "--preload", join(import.meta.dir, "navigation-faults.ts"), "./apps/web/tests/app-navigation.test.tsx"],
    { cwd: ROOT, env: { ...process.env, NAVIGATION_FAULT: fault, ...env }, stdout: "pipe", stderr: "pipe" },
  );
  const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return { output: stdout + stderr, failed: code !== 0 };
}

const quoted = async (fault: string) => {
  const { output, failed } = await runNavigation(fault);
  return {
    failed,
    quotesFirst: output.includes(["bifrost", "fault", "first"].join("-")),
    quotesSecond: output.includes(["bifrost", "fault", "second"].join("-")),
  };
};

const FIRST_ONLY = { failed: true, quotesFirst: true, quotesSecond: false };

describe("navigation test listens to React", () => {
  test("with two siblings sharing a key it fails (failed true) and quotes 'Encountered two children with the same key'", async () => {
    const { output, failed } = await runNavigation("duplicate-key");
    expect({ failed, quotesKeyWarning: output.includes("Encountered two children with the same key") }).toEqual({ failed: true, quotesKeyWarning: true });
  }, 30_000);

  test("two console.error calls during the walk fail it and the message quotes the first one only", async () => {
    expect(await quoted("console-error")).toEqual(FIRST_ONLY);
  }, 30_000);

  test("two console.warn calls during the walk fail it and the message quotes the first one only", async () => {
    expect(await quoted("console-warn")).toEqual(FIRST_ONLY);
  }, 30_000);

  test("an uncaught error thrown from a timer during the walk fails it (failed true) and is quoted (quotesFirst true)", async () => {
    expect(await quoted("uncaught-error")).toEqual(FIRST_ONLY);
  }, 30_000);

  test("a request the fake API does not know, even if its error is caught, fails it (failed true) and is named (namesRequest true)", async () => {
    const { output, failed } = await runNavigation("unknown-request");
    expect({ failed, namesRequest: output.includes(["bifrost", "fault", "request"].join("-")) }).toEqual({ failed: true, namesRequest: true });
  }, 30_000);

  test("offline it passes, loads 2 different projects with never more than 1 screen, and restores console, fetch and DOM globals", async () => {
    const { output, failed } = await runNavigation("");
    const report = JSON.parse(/^NAVIGATION_REPORT (.*)$/m.exec(output)?.[1] ?? "{}") as Record<string, unknown>;
    expect<object>({ failed, ...report }).toEqual({ failed: false, loadedProjects: 2, maxScreens: 1, consoleRestored: true, fetchRestored: true, domRemoved: true });
  }, 30_000);

  test("with NODE_ENV=production it fails (failed true) with a message naming React development mode (namesDevelopmentMode true)", async () => {
    const { output, failed } = await runNavigation("", { NODE_ENV: "production" });
    expect({ failed, namesDevelopmentMode: /development (mode|build)/i.test(output) }).toEqual({ failed: true, namesDevelopmentMode: true });
  }, 30_000);
});
