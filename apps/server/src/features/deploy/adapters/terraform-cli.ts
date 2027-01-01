import { mkdir } from "node:fs/promises";
import { InvalidState } from "../../../shared/errors.js";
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

export class TerraformCli implements TerraformRunner, TerraformCommands {
  private readonly running = new Set<number>();

  constructor(
    readonly binary: string,
    private readonly pluginCache: string,
  ) {}

  run(command: TerraformCommand, invocation: TerraformInvocation): Promise<TerraformResult> {
    return this.execute(terraformArgs(command), { ...invocation, collect: command.op.startsWith("show") });
  }

  async execute(args: readonly string[], { cwd, aws, gcp, signal, onLine, collect, stop: { graceMs, termMs } = RUN_STOP }: TerraformExecution): Promise<TerraformResult> {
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
    const timers: ReturnType<typeof setTimeout>[] = [];
    const stop = (): void => {
      this.signalGroup(pid, "SIGINT");
      timers.push(setTimeout(() => this.signalGroup(pid, "SIGTERM"), graceMs));
      timers.push(setTimeout(() => this.signalGroup(pid, "SIGKILL"), graceMs + termMs));
    };
    signal.addEventListener("abort", stop, { once: true });

    const collected: string[] | null = collect ? [] : null;
    const stderrLines: string[] = [];
    await Promise.all([
      pumpLines(proc.stdout, onLine, collected),
      pumpLines(proc.stderr, (l) => (collected ? stderrLines.push(l) : onLine(l)), null),
    ]);
    const exitCode = await proc.exited;
    signal.removeEventListener("abort", stop);
    for (const t of timers) clearTimeout(t);
    this.running.delete(pid);
    if (collected && exitCode !== 0) for (const l of stderrLines) onLine(l);
    return { exitCode, stdout: collected ? collected.join("") : "" };
  }

  killAll(): void {
    for (const pid of this.running) this.signalGroup(pid, "SIGTERM");
  }

  private signalGroup(pid: number, sig: NodeJS.Signals): void {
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
}
