import { mkdir } from "node:fs/promises";
import { InvalidState } from "../../../shared/errors.js";
import { terraformEnv } from "./process-env.js";
import type { TerraformCommand, TerraformInvocation, TerraformResult, TerraformRunner } from "../domain/ports.js";

const GRACE_MS = 60_000;
const TERM_MS = 15_000;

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

export class TerraformCli implements TerraformRunner {
  private readonly running = new Set<number>();

  constructor(
    private readonly binary: string,
    private readonly pluginCache: string,
  ) {}

  async run(command: TerraformCommand, { cwd, aws, signal, onLine }: TerraformInvocation): Promise<TerraformResult> {
    if (signal.aborted) return { exitCode: 130, stdout: "" };
    await mkdir(this.pluginCache, { recursive: true });
    let proc: ReturnType<typeof Bun.spawn<"ignore", "pipe", "pipe">>;
    try {
      proc = Bun.spawn([this.binary, ...terraformArgs(command)], {
        cwd,
        env: terraformEnv(process.env, aws, this.pluginCache),
        stdin: "ignore",
        stdout: "pipe",
        stderr: "pipe",
        detached: true,
      });
    } catch {
      throw new InvalidState(`No se pudo ejecutar "${this.binary}". Instala Terraform o define BIFROST_TERRAFORM_BIN.`);
    }
    const pid = proc.pid;
    this.running.add(pid);
    const timers: ReturnType<typeof setTimeout>[] = [];
    const stop = (): void => {
      this.signalGroup(pid, "SIGINT");
      timers.push(setTimeout(() => this.signalGroup(pid, "SIGTERM"), GRACE_MS));
      timers.push(setTimeout(() => this.signalGroup(pid, "SIGKILL"), GRACE_MS + TERM_MS));
    };
    signal.addEventListener("abort", stop, { once: true });

    const collected: string[] | null = command.op.startsWith("show") ? [] : null;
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
