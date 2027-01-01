import { afterAll, afterEach, describe, expect, spyOn, test } from "bun:test";
import { supervise, TerraformCli, type StartedProcess, type TerraformExecution } from "#server/features/deploy/adapters/terraform-cli.js";

const STOP = { graceMs: 80, termMs: 80 };
const POLITE = "echo ready; while :; do sleep 0.02; done";
const STUBBORN = `trap '' INT TERM; ${POLITE}`;

const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const start = (script: string) => Bun.spawn(["/bin/sh", "-c", script], { stdin: "ignore", stdout: "pipe", stderr: "pipe", detached: true });

const never = (): AbortSignal => new AbortController().signal;
const boom = new Error("boom");
const explode = (): void => {
  throw boom;
};

const kill = spyOn(process, "kill");
afterEach(() => void kill.mockClear());
afterAll(() => kill.mockRestore());

const signalsSent = (): unknown[] => kill.mock.calls.filter(([pid]) => pid < 0).map(([, sig]) => sig);

/** Waits longer than every stop timer, so one that was left behind would send its signal. */
async function expectNothingLeft(): Promise<void> {
  kill.mockClear();
  await Bun.sleep(STOP.graceMs + STOP.termMs + 40);
  expect(kill).not.toHaveBeenCalled();
}

/** Its stderr fails when the process writes its first line, so it already had time to set its traps. */
function withFailingStderr(proc: ReturnType<typeof start>): StartedProcess & { breakStream: () => void } {
  let breakStream = (): void => undefined;
  const stderr = new ReadableStream<Uint8Array>({ start: (controller) => void (breakStream = () => controller.error(boom)) });
  return { pid: proc.pid, stdout: proc.stdout, stderr, exited: proc.exited, breakStream: () => breakStream() };
}

describe.each([
  ["stops when asked", POLITE, ["SIGINT"]],
  ["ignores SIGINT and SIGTERM", STUBBORN, ["SIGINT", "SIGTERM", "SIGKILL"]],
])("a process that %s", (_, script, signals) => {
  test("is dead when a failing line handler rejects the run", async () => {
    const proc = start(script);
    const run = supervise(proc, { signal: never(), onLine: explode, collect: false, stop: STOP });
    expect(await run.catch((err: unknown) => err)).toBe(boom);
    expect(isAlive(proc.pid)).toBe(false);
    expect(signalsSent()).toEqual(signals);
    await expectNothingLeft();
  });

  test("is dead when a failing stream rejects the run", async () => {
    const proc = start(script);
    const failing = withFailingStderr(proc);
    const run = supervise(failing, { signal: never(), onLine: failing.breakStream, collect: false, stop: STOP });
    expect(await run.catch((err: unknown) => err)).toBe(boom);
    expect(isAlive(proc.pid)).toBe(false);
    expect(signalsSent()).toEqual(signals);
    await expectNothingLeft();
  });
});

test("a failure after a cancellation doesn't interrupt a second time", async () => {
  const controller = new AbortController();
  const proc = start(`trap 'echo stopping' INT; ${POLITE}`);
  const onLine = (line: string): void => {
    if (line === "ready") controller.abort();
    else explode();
  };
  const run = supervise(proc, { signal: controller.signal, onLine, collect: false, stop: STOP });
  expect(await run.catch((err: unknown) => err)).toBe(boom);
  expect(signalsSent()).toEqual(["SIGINT", "SIGTERM"]);
});

describe("TerraformCli", () => {
  const cli = new TerraformCli("/bin/sh", import.meta.dir);
  const execute = async (script: string, options: Partial<TerraformExecution> = {}) => {
    const lines: string[] = [];
    const result = await cli.execute(["-c", script], { cwd: import.meta.dir, aws: null, gcp: null, signal: never(), onLine: (l) => lines.push(l), collect: false, stop: STOP, ...options });
    return { ...result, lines: lines.sort() };
  };

  test("stopping everything after a failed run signals nothing", async () => {
    expect(await execute(POLITE, { onLine: explode }).catch((err: unknown) => err)).toBe(boom);
    kill.mockClear();
    cli.killAll();
    expect(kill).not.toHaveBeenCalled();
  });

  test("a handler that throws on the collected errors leaves nothing behind", async () => {
    expect(await execute("echo bad >&2; exit 1", { collect: true, onLine: explode }).catch((err: unknown) => err)).toBe(boom);
    cli.killAll();
    expect(kill).not.toHaveBeenCalled();
  });

  test("success and non-zero exits return their code and output", async () => {
    expect(await execute("echo out; printf 'err\\r\\ntail' >&2")).toEqual({ exitCode: 0, stdout: "", lines: ["err", "out", "tail"] });
    expect(await execute("echo out; echo err >&2; exit 3")).toEqual({ exitCode: 3, stdout: "", lines: ["err", "out"] });
    expect(await execute("echo out; echo err >&2", { collect: true })).toEqual({ exitCode: 0, stdout: "out\n", lines: [] });
    expect(await execute("echo out; echo err >&2; exit 3", { collect: true })).toEqual({ exitCode: 3, stdout: "out\n", lines: ["err"] });
    expect(kill).not.toHaveBeenCalled();
  });

  test("a cancellation interrupts the run and returns its exit code", async () => {
    const controller = new AbortController();
    const onLine = (): void => controller.abort();
    const { exitCode } = await execute("trap 'exit 1' INT; echo ready; while :; do sleep 0.02; done", { signal: controller.signal, onLine });
    expect(exitCode).toBe(1);
    expect(signalsSent()).toEqual(["SIGINT"]);
    await expectNothingLeft();
    expect((await execute("echo out", { signal: AbortSignal.abort() })).exitCode).toBe(130);
  });
});
