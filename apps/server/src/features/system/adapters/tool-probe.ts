import { whichTool, widenPath } from "./tool-path.js";
import type { FoundTool, ToolProbe } from "../domain/tools.js";

const VERSION_TIMEOUT_MS = 5000;

export interface PathToolProbeOptions {
  rescanPathOnRefresh?: boolean;
}

export class PathToolProbe implements ToolProbe {
  constructor(private readonly options: PathToolProbeOptions = {}) {}

  async refresh(): Promise<void> {
    if (this.options.rescanPathOnRefresh) await widenPath(process.env, { force: true });
  }

  async find(command: string): Promise<FoundTool | null> {
    const path = command.includes("/") ? ((await Bun.file(command).exists()) ? command : null) : whichTool(command);
    if (!path) return null;
    return { path, version: await versionOf(path) };
  }
}

async function versionOf(path: string): Promise<string | null> {
  try {
    // Nobody reads stderr, and a full pipe would block a tool that writes a lot to it.
    const proc = Bun.spawn([path, "--version"], { stdout: "pipe", stderr: "ignore", stdin: "ignore", env: { ...process.env, TF_IN_AUTOMATION: "1", GH_NO_UPDATE_NOTIFIER: "1" } });
    const timer = setTimeout(() => proc.kill(), VERSION_TIMEOUT_MS);
    const out = await new Response(proc.stdout).text();
    clearTimeout(timer);
    await proc.exited;
    return out.split("\n").find((l) => l.trim())?.trim().slice(0, 120) ?? null;
  } catch {
    return null;
  }
}
