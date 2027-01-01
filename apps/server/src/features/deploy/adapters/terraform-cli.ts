import { mkdir } from "node:fs/promises";
import { InvalidState } from "#server/shared/errors.js";
import { terraformEnv } from "./process-env.js";
import type { TerraformCommand, TerraformInvocation, TerraformResult, TerraformRunner } from "../domain/ports.js";

const INSTALL_HINT = "Install Terraform or set BIFROST_TERRAFORM_BIN.";
const GRACE_MS = 60_000;
const TERM_MS = 15_000;
const RUN_STOP: StopTimes = { graceMs: GRACE_MS, termMs: TERM_MS };

interface StopTimes {
  graceMs: number;
  termMs: number;
}

export interface TerraformExecution extends Omit<TerraformInvocation, "projectId"> {
  collect: boolean;
  stop?: StopTimes;
}

export interface StartedProcess {
  readonly pid: number;
  readonly stdout: ReadableStream<Uint8Array>;
  readonly stderr: ReadableStream<Uint8Array>;
  readonly exited: Promise<number>;
}

export interface TerraformCommands {
  readonly binary: string;
  execute(args: readonly string[], execution: TerraformExecution): Promise<TerraformResult>;
}

export function terraformArgs(command: TerraformCommand): string[] {
  switch (command.op) {
    case "init":
      return ["init", "-input=false", "-no-color"];
    case "validate":
      return ["validate", "-no-color"];
    case "plan":
      return ["plan", "-input=false", "-no-color", "-json", `-out=${command.planFile}`, ...(command.destroy ? ["-destroy"] : [])];
    case "apply":
      return ["apply", "-input=false", "-no-color", "-json", command.planFile];
    case "show-plan":
      return ["show", "-json", "-no-color", command.planFile];
    case "show-state":
      return ["show", "-json", "-no-color"];
  }
}

async function pumpLines(stream: ReadableStream<Uint8Array>, onLine: (line: string) => void, collect: string[] | null): Promise<void> {
  const decoder = new TextDecoder();
  let rest = "";
  for await (const chunk of stream) {
    const text = decoder.decode(chunk, { stream: true });
    if (collect) {
      collect.push(text);
      continue;
    }
    const parts = (rest + text).split("\n");
    rest = parts.pop() ?? "";
    for (const line of parts) onLine(line.replace(/\r$/, ""));
  }
  const tail = decoder.decode();
  if (collect) collect.push(tail);
  else if (rest + tail) onLine(rest + tail);
}

function signalGroup(pid: number, sig: NodeJS.Signals): void {
  try {
    process.kill(-pid, sig);
  } catch {
    try {
      process.kill(pid, sig);
    } catch {
      return;
    }
  }
}

/** Follows a started process to its end. Whether it resolves or rejects, the process has exited and no timer is left. */
export async function supervise(
  proc: StartedProcess,
  { signal, onLine, collect, stop }: Pick<TerraformExecution, "signal" | "onLine" | "collect"> & { stop: StopTimes },
): Promise<TerraformResult> {
  let timers: ReturnType<typeof setTimeout>[] = [];
  // Only the first stop counts, because a second SIGINT makes Terraform quit without saving its state.
  const stopWithin = (graceMs: number, termMs: number): void => {
    if (timers.length) return;
    signalGroup(proc.pid, "SIGINT");
    timers = [setTimeout(() => signalGroup(proc.pid, "SIGTERM"), graceMs), setTimeout(() => signalGroup(proc.pid, "SIGKILL"), graceMs + termMs)];
  };
  const cancel = (): void => stopWithin(stop.graceMs, stop.termMs);
  let failed = false;
  const failure = Promise.withResolvers<never>();
  // After a failure the output is still read, so the process can't block on a full pipe while it stops.
  const deliver = (line: string): void => {
    if (failed) return;
    try {
      onLine(line);
    } catch (error) {
      failed = true;
      failure.reject(error);
    }
  };
  const collected: string[] | null = collect ? [] : null;
  const stderrLines: string[] = [];
  let exitCode: number;
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const pumps = [pumpLines(proc.stdout, deliver, collected), pumpLines(proc.stderr, collected ? (l) => stderrLines.push(l) : deliver, null)];
    await Promise.race([Promise.all(pumps), failure.promise]);
    exitCode = await proc.exited;
  } catch (error) {
    failed = true;
    // Nobody waits for a graceful end here, so it takes half of a cancellation.
    stopWithin(stop.graceMs / 2, stop.termMs / 2);
    await proc.exited;
    throw error;
  } finally {
    signal.removeEventListener("abort", cancel);
    for (const timer of timers) clearTimeout(timer);
  }
  if (exitCode !== 0) for (const line of stderrLines) onLine(line);
  return { exitCode, stdout: collected ? collected.join("") : "" };
}

export class TerraformCli implements TerraformRunner, TerraformCommands {
  private readonly running = new Set<number>();

  constructor(
    readonly binary: string,
    private readonly pluginCache: string,
  ) {}

  run(command: TerraformCommand, invocation: TerraformInvocation): Promise<TerraformResult> {
    return this.execute(terraformArgs(command), { ...invocation, collect: command.op.startsWith("show") });
  }

  async execute(args: readonly string[], { cwd, aws, gcp, signal, onLine, collect, stop = RUN_STOP }: TerraformExecution): Promise<TerraformResult> {
    if (signal.aborted) return { exitCode: 130, stdout: "" };
    await mkdir(this.pluginCache, { recursive: true });
    let proc: ReturnType<typeof Bun.spawn<"ignore", "pipe", "pipe">>;
    try {
      proc = Bun.spawn([this.binary, ...args], {
        cwd,
        env: terraformEnv(process.env, { aws, gcp }, this.pluginCache),
        stdin: "ignore",
        stdout: "pipe",
        stderr: "pipe",
        detached: true,
      });
    } catch {
      throw new InvalidState(`Could not run "${this.binary}". ${INSTALL_HINT}`, undefined, `Could not run Terraform. ${INSTALL_HINT}`);
    }
    const pid = proc.pid;
    this.running.add(pid);
    try {
      return await supervise(proc, { signal, onLine, collect, stop });
    } finally {
      this.running.delete(pid);
    }
  }

  killAll(): void {
    for (const pid of this.running) signalGroup(pid, "SIGTERM");
  }
}
