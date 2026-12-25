import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { DEFAULT_AWS_PROFILE, type AwsIdentity, type ChangeAction, type AwsTarget } from "@bifrost/shared";
import type { AwsAccounts, TerraformCommand, TerraformInvocation, TerraformResult, TerraformRunner } from "../domain/ports.js";

interface SimResource {
  address: string;
  type: string;
}

interface SimState {
  resources: SimResource[];
  outputs: string[];
}

interface SimPlan {
  changes: Array<SimResource & { action: ChangeAction }>;
  outputs: string[];
}

const RESOURCE = /^resource\s+"([^"]+)"\s+"([^"]+)"/;
const OUTPUT = /^output\s+"([^"]+)"/;
const FAILING = /fail|falla/i;
const SIMULATED_ACCOUNT = "123456789012";

const sleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (ms <= 0 || signal.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => (clearTimeout(t), resolve()), { once: true });
  });

const ui = (message: string, extra: Record<string, unknown> = {}): string => JSON.stringify({ "@level": "info", "@message": message, ...extra });

const ACTIONS: Record<ChangeAction, string[]> = { create: ["create"], update: ["update"], delete: ["delete"], replace: ["delete", "create"] };
const VERB: Record<ChangeAction, string> = { create: "Creating", update: "Modifying", delete: "Destroying", replace: "Replacing" };
const DONE: Record<ChangeAction, string> = { create: "Creation", update: "Modifications", delete: "Destruction", replace: "Creation" };

export class SimulatedTerraform implements TerraformRunner {
  constructor(private readonly stepMs = 450) {}

  async run(command: TerraformCommand, { cwd, signal, onLine }: TerraformInvocation): Promise<TerraformResult> {
    switch (command.op) {
      case "init":
        for (const line of ["Initializing the backend...", "Initializing provider plugins...", "- Using simulated hashicorp/aws", "Terraform has been successfully initialized! (simulado)"]) {
          await sleep(this.stepMs / 3, signal);
          if (signal.aborted) return { exitCode: 130, stdout: "" };
          onLine(line);
        }
        return { exitCode: 0, stdout: "" };
      case "validate": {
        await sleep(this.stepMs / 2, signal);
        if (signal.aborted) return { exitCode: 130, stdout: "" };
        const config = await this.readConfig(cwd);
        onLine(`Leídos ${config.resources.length} recursos y ${config.outputs.length} outputs (simulado).`);
        onLine("Success! The configuration is valid.");
        return { exitCode: 0, stdout: "" };
      }
      case "plan":
        return this.plan(cwd, command.destroy, command.planFile, signal, onLine);
      case "apply":
        return this.apply(cwd, command.planFile, signal, onLine);
      case "show-plan": {
        const plan = (await Bun.file(join(cwd, command.planFile)).json()) as SimPlan;
        const resource_changes = plan.changes.map((c) => ({ address: c.address, mode: "managed", type: c.type, change: { actions: ACTIONS[c.action] } }));
        return { exitCode: 0, stdout: JSON.stringify({ resource_changes }) };
      }
      case "show-state": {
        const state = await this.readState(cwd);
        const outputs = Object.fromEntries(
          state.outputs.map((name) => [name, { sensitive: false, value: /url|endpoint|invoke/i.test(name) ? `https://simulado.example.com/${name}` : `sim-${name}` }]),
        );
        const resources = state.resources.map((r) => ({ ...r, mode: "managed", name: r.address.split(".")[1] ?? "" }));
        return { exitCode: 0, stdout: JSON.stringify({ values: { outputs, root_module: { resources } } }) };
      }
    }
  }

  private async plan(cwd: string, destroy: boolean, planFile: string, signal: AbortSignal, onLine: (l: string) => void): Promise<TerraformResult> {
    const config = await this.readConfig(cwd);
    const state = await this.readState(cwd);
    const inState = new Set(state.resources.map((r) => r.address));
    const inConfig = new Set(config.resources.map((r) => r.address));
    const changes: SimPlan["changes"] = destroy
      ? state.resources.map((r) => ({ ...r, action: "delete" as const }))
      : [
          ...config.resources.filter((r) => !inState.has(r.address)).map((r) => ({ ...r, action: "create" as const })),
          ...state.resources.filter((r) => !inConfig.has(r.address)).map((r) => ({ ...r, action: "delete" as const })),
        ];
    onLine(ui("Terraform 1.17 (simulado)", { type: "version" }));
    for (const c of changes) {
      await sleep(this.stepMs / 6, signal);
      if (signal.aborted) return { exitCode: 130, stdout: "" };
      onLine(ui(`${c.address}: Plan to ${c.action}`, { type: "planned_change" }));
    }
    const add = changes.filter((c) => c.action === "create").length;
    const del = changes.filter((c) => c.action === "delete").length;
    onLine(ui(`Plan: ${add} to add, 0 to change, ${del} to destroy.`, { type: "change_summary" }));
    await Bun.write(join(cwd, planFile), JSON.stringify({ changes, outputs: destroy ? [] : config.outputs } satisfies SimPlan));
    return { exitCode: 0, stdout: "" };
  }

  private async apply(cwd: string, planFile: string, signal: AbortSignal, onLine: (l: string) => void): Promise<TerraformResult> {
    const plan = (await Bun.file(join(cwd, planFile)).json()) as SimPlan;
    const state = await this.readState(cwd);
    let failed = false;
    for (const c of plan.changes) {
      if (signal.aborted) break;
      const hook = { resource: { addr: c.address, resource_type: c.type }, action: c.action };
      onLine(ui(`${c.address}: ${VERB[c.action]}...`, { type: "apply_start", hook }));
      await sleep(this.stepMs / 2, signal);
      if (!signal.aborted && this.stepMs > 0)
        onLine(ui(`${c.address}: Still ${VERB[c.action].toLowerCase()}... [10s elapsed]`, { type: "apply_progress", hook: { ...hook, elapsed_seconds: 10 } }));
      await sleep(this.stepMs / 2, signal);
      if (FAILING.test(c.address)) {
        failed = true;
        onLine(ui(`${c.address}: ${VERB[c.action]} errored`, { type: "apply_errored", hook }));
        onLine(
          JSON.stringify({
            "@level": "error",
            "@message": `Error: simulated failure creating ${c.address}`,
            type: "diagnostic",
            diagnostic: { severity: "error", summary: `simulated failure creating ${c.address}`, detail: "El nombre del bloque contiene 'falla', así que la simulación lo hace fallar.", address: c.address },
          }),
        );
        continue;
      }
      if (c.action === "delete") state.resources = state.resources.filter((r) => r.address !== c.address);
      else if (!state.resources.some((r) => r.address === c.address)) state.resources.push({ address: c.address, type: c.type });
      await this.writeState(cwd, state);
      onLine(ui(`${c.address}: ${DONE[c.action]} complete after 1s (simulado)`, { type: "apply_complete", hook }));
    }
    state.outputs = state.resources.length ? plan.outputs : [];
    await this.writeState(cwd, state);
    if (signal.aborted) {
      onLine("Interrupt received. Gracefully shutting down... (simulado)");
      return { exitCode: 1, stdout: "" };
    }
    onLine(ui(failed ? "Apply finished with errors." : `Apply complete! Resources: ${plan.changes.length} changed.`, { type: "change_summary" }));
    return { exitCode: failed ? 1 : 0, stdout: "" };
  }

  private async readConfig(cwd: string): Promise<{ resources: SimResource[]; outputs: string[] }> {
    const resources: SimResource[] = [];
    const outputs: string[] = [];
    for (const name of (await readdir(cwd)).filter((n) => n.endsWith(".tf")).sort()) {
      for (const line of (await Bun.file(join(cwd, name)).text()).split("\n")) {
        const r = RESOURCE.exec(line);
        if (r) resources.push({ address: `${r[1]}.${r[2]}`, type: r[1] ?? "" });
        const o = OUTPUT.exec(line);
        if (o?.[1]) outputs.push(o[1]);
      }
    }
    return { resources, outputs };
  }

  private stateFile(cwd: string): string {
    return join(cwd, "..", "..", "simulated-state.json");
  }

  private async readState(cwd: string): Promise<SimState> {
    const raw = (await Bun.file(this.stateFile(cwd)).json().catch(() => null)) as SimState | null;
    return raw ?? { resources: [], outputs: [] };
  }

  private async writeState(cwd: string, state: SimState): Promise<void> {
    await Bun.write(this.stateFile(cwd), JSON.stringify(state, null, 2));
  }
}

export class SimulatedAws implements AwsAccounts {
  async profiles(): Promise<string[]> {
    return [DEFAULT_AWS_PROFILE, "sandbox"];
  }

  async identity(target: AwsTarget): Promise<AwsIdentity> {
    return { account: SIMULATED_ACCOUNT, arn: `arn:aws:iam::${SIMULATED_ACCOUNT}:user/simulado-${target.profile}` };
  }
}
