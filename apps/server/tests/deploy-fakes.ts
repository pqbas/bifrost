import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type { AwsIdentity, AwsTarget, Diagram, GcpIdentity, GcpProjectsResponse, GcpTarget, TerraformFile } from "@bifrost/shared";
import { SimulatedTerraform } from "../src/features/deploy/adapters/simulated-terraform.js";
import { googleErrors } from "../src/features/deploy/google/domain/errors.js";
import type { AwsAccounts } from "../src/features/deploy/aws/domain/ports.js";
import type { GoogleAccounts } from "../src/features/deploy/google/domain/ports.js";
import type { TerraformCommand, TerraformInvocation, TerraformResult, TerraformRunner } from "../src/features/deploy/domain/ports.js";
import { InvalidInput } from "../src/shared/errors.js";

type Op = TerraformCommand["op"];

export interface RecordedCall {
  op: Op;
  cwd: string;
  aws: AwsTarget | null;
  gcp: GcpTarget | null;
  files: Record<string, string>;
}

async function tfFiles(cwd: string): Promise<Record<string, string>> {
  const names = (await readdir(cwd).catch(() => [] as string[])).filter((n) => n.endsWith(".tf")).sort();
  return Object.fromEntries(await Promise.all(names.map(async (n) => [n, await Bun.file(join(cwd, n)).text()] as const)));
}

export class ScriptedTerraform implements TerraformRunner {
  readonly calls: RecordedCall[] = [];
  readonly failing = new Map<Op, { exitCode: number; summary: string }>();
  private readonly gates = new Map<Op, { opened: Promise<void>; open: () => void; reached: Promise<void>; arrive: () => void }>();
  private readonly engine = new SimulatedTerraform(0);

  hold(op: Op): { reached: Promise<void>; release: () => void } {
    let open = (): void => undefined;
    let arrive = (): void => undefined;
    const opened = new Promise<void>((r) => (open = r));
    const reached = new Promise<void>((r) => (arrive = r));
    this.gates.set(op, { opened, open, reached, arrive });
    return { reached, release: () => (this.gates.delete(op), open()) };
  }

  fail(op: Op, summary: string, exitCode = 1): void {
    this.failing.set(op, { exitCode, summary });
  }

  async run(command: TerraformCommand, invocation: TerraformInvocation): Promise<TerraformResult> {
    this.calls.push({ op: command.op, cwd: invocation.cwd, aws: invocation.aws, gcp: invocation.gcp, files: await tfFiles(invocation.cwd) });
    const gate = this.gates.get(command.op);
    if (gate) {
      gate.arrive();
      await Promise.race([gate.opened, new Promise<void>((r) => invocation.signal.addEventListener("abort", () => r(), { once: true }))]);
      if (invocation.signal.aborted) {
        invocation.onLine("Interrupt received.");
        return { exitCode: 1, stdout: "" };
      }
    }
    const failure = this.failing.get(command.op);
    if (failure) {
      invocation.onLine(
        JSON.stringify({
          "@message": `Error: ${failure.summary}`,
          type: "diagnostic",
          diagnostic: { severity: "error", summary: failure.summary, detail: "scripted failure" },
        }),
      );
      return { exitCode: failure.exitCode, stdout: "" };
    }
    return this.engine.run(command, invocation);
  }

  ops(): Op[] {
    return this.calls.map((c) => c.op);
  }
}

export class FakeAws implements AwsAccounts {
  account = "111111111111";
  failure: string | null = null;
  readonly asked: AwsTarget[] = [];

  async profiles(): Promise<string[]> {
    return ["default", "sandbox"];
  }

  async identity(settings: AwsTarget): Promise<AwsIdentity> {
    this.asked.push(settings);
    if (this.failure) throw new InvalidInput(this.failure);
    return { account: this.account, arn: `arn:aws:iam::${this.account}:user/test` };
  }
}

export class FakeGoogle implements GoogleAccounts {
  account = "ana@example.com";
  failure: Error | null = null;
  readonly asked: Array<GcpTarget | null> = [];

  async projects(): Promise<GcpProjectsResponse> {
    if (this.failure) throw this.failure;
    return { account: this.account, projects: [{ id: "shop-dev", name: "Shop dev" }] };
  }

  async identity(target: GcpTarget | null): Promise<GcpIdentity> {
    this.asked.push(target);
    if (this.failure) throw this.failure;
    if (!target) throw googleErrors.targetMissing();
    return { account: this.account, ...target };
  }
}

const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "block";

export function fakeGenerate(diagram: Diagram): TerraformFile[] {
  const main: string[] = [];
  const mainRanges: TerraformFile["ranges"] = [];
  const outputs: string[] = [];
  const outputRanges: TerraformFile["ranges"] = [];
  const names = new Map<string, string>();
  diagram.nodes.forEach((n, i) => {
    const name = `${slug(n.name ?? n.kind)}_${i}`;
    names.set(n.id, name);
    const start = main.length + 1;
    main.push(`resource "aws_fake_${n.kind.toLowerCase()}" "${name}" {`, `  name = "${name}"`, "}");
    mainRanges.push({ start, end: main.length, nodeIds: [n.id], edgeIds: [] });
    const oStart = outputs.length + 1;
    outputs.push(`output "${name}_url" {`, `  value = aws_fake_${n.kind.toLowerCase()}.${name}.name`, "}");
    outputRanges.push({ start: oStart, end: outputs.length, nodeIds: [n.id], edgeIds: [] });
  });
  const wiring: string[] = [];
  const wiringRanges: TerraformFile["ranges"] = [];
  for (const e of diagram.edges) {
    const start = wiring.length + 1;
    wiring.push(`resource "aws_fake_link" "${names.get(e.source)}_to_${names.get(e.target)}" {`, "}");
    wiringRanges.push({ start, end: wiring.length, nodeIds: [e.source, e.target], edgeIds: [e.id] });
  }
  const versions = 'terraform {\n  required_version = ">= 1.5"\n}\n\nresource "aws_fake_shared" "project" {\n}\n';
  return [
    { name: "versions.tf", content: versions, ranges: [] },
    { name: "main.tf", content: main.join("\n") + "\n", ranges: mainRanges },
    { name: "wiring.tf", content: wiring.join("\n") + "\n", ranges: wiringRanges },
    { name: "outputs.tf", content: outputs.join("\n") + "\n", ranges: outputRanges },
  ];
}
