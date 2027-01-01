import { copyFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { cloudOfResourceType, DEFAULT_PROJECT, type ChangeAction } from "@bifrost/shared";
import { sleep, untilAborted } from "../../../shared/abort.js";
import { scanResources } from "../check/domain/scan.js";
import type { TerraformCommand, TerraformInvocation, TerraformResult, TerraformRunner } from "../domain/ports.js";
import { defaultSimulatedName, fixedSimulatedName, newSimulatedName, sameResource, SimulatedCloud, type SimulatedIdentity, type SimulatedProject, type SimulatedResource } from "./simulated-cloud.js";

export const SIMULATED_STATE_FILE = "simulated-state.json";

export interface SimResource {
  address: string;
  type: string;
}

/** What a cloud remembers outside the Terraform state, told of every resource that is deleted. */
export interface SimulatedStore {
  deleted(projectId: string, resource: SimResource): Promise<void>;
}

interface SimStateEntry extends SimResource {
  name?: string;
  password?: string;
}

interface SimState {
  resources: SimStateEntry[];
  outputs: string[];
}

export interface SimProblem {
  summary: string;
  detail: string;
  /** Written as a plain error line, outside the diagnostics. */
  text?: string;
}

interface MaybeNamedResource extends SimResource {
  fixedName?: string;
}

interface SimConfig {
  resources: MaybeNamedResource[];
  outputs: string[];
  importedAddresses: ReadonlySet<string>;
}

interface SimChange extends MaybeNamedResource {
  action: ChangeAction;
}

interface SimPlan {
  isAdoptionRetry?: boolean;
  changes: SimChange[];
  outputs: string[];
  prior_state: { resources: SimStateEntry[] };
}

const NEVER_ENDS = Symbol("never ends");
type ChangeResult = SimProblem | typeof NEVER_ENDS | null;

const withoutPassword = ({ address, type }: SimStateEntry): SimResource => ({ address, type });

export const simulatedOutput = (name: string): string => (/url|endpoint|invoke/i.test(name) ? `https://simulated.example.com/${name}` : `sim-${name}`);
const RESOURCE = /^resource\s+"([^"]+)"\s+"([^"]+)"/;
const IMPORT = /^import \{\n([\s\S]*?)^\}/gm;
const IMPORT_TARGET = /^\s*to\s*=\s*(\S+)/m;
const PROVIDER_SOURCE = /source\s*=\s*"([\w-]+\/[\w-]+)"/;
const OUTPUT = /^output\s+"([^"]+)"/;
const FAILING = /fail|falla/i;
const LEFT_OUTSIDE_THE_STATE = /orphan/i;
const PROJECT_SLUG = /^variable "project" \{[^}]*?^ *default *= "([^"]+)"/m;

const nameOf = ({ address, name }: SimStateEntry): string => name ?? defaultSimulatedName(address);
const identityOf = (entry: SimStateEntry): SimulatedIdentity => ({ type: entry.type, name: nameOf(entry) });
const isInSomeCloud = ({ type }: SimResource): boolean => cloudOfResourceType(type) !== null;

const ui = (message: string, extra: Record<string, unknown> = {}): string => JSON.stringify({ "@level": "info", "@message": message, ...extra });

const errorLine = ({ summary, detail, text }: SimProblem, address?: string): string =>
  JSON.stringify(text ? { "@level": "error", "@message": text } : { "@level": "error", "@message": `Error: ${summary}`, type: "diagnostic", diagnostic: { severity: "error", summary, detail, address } });

const ACTIONS: Record<ChangeAction, string[]> = { create: ["create"], update: ["update"], delete: ["delete"], replace: ["delete", "create"], adopt: ["no-op"] };
const VERB: Record<ChangeAction, string> = { create: "Creating", update: "Modifying", delete: "Destroying", replace: "Replacing", adopt: "Importing" };
const DONE: Record<ChangeAction, string> = { create: "Creation", update: "Modifications", delete: "Destruction", replace: "Creation", adopt: "Import" };

const terraformChange = (c: SimChange): Record<string, unknown> => ({
  actions: ACTIONS[c.action],
  ...(c.action === "adopt" ? { importing: { id: c.fixedName ?? defaultSimulatedName(c.address) } } : {}),
});

const conflictOf = (address: string): SimProblem => ({
  summary: `simulated conflict: ${address} already exists in the cloud`,
  detail: "A resource with that name is outside the state.",
});

export class SimulatedTerraform implements TerraformRunner {
  constructor(
    private readonly stepMs = 450,
    private readonly store?: SimulatedStore,
    private readonly cloud = new SimulatedCloud(),
    private readonly creationFailures: (address: string) => Promise<SimProblem | null> = async () => null,
  ) {}

  async run(command: TerraformCommand, { projectId, cwd, signal, onLine }: TerraformInvocation): Promise<TerraformResult> {
    switch (command.op) {
      case "init":
        for (const line of ["Initializing the backend...", "Initializing provider plugins...", ...(await this.providers(cwd)).map((p) => `- Using simulated ${p}`), "Terraform has been successfully initialized! (simulated)"]) {
          await sleep(this.stepMs / 3, signal);
          if (signal.aborted) return { exitCode: 130, stdout: "" };
          onLine(line);
        }
        return { exitCode: 0, stdout: "" };
      case "validate": {
        await sleep(this.stepMs / 2, signal);
        if (signal.aborted) return { exitCode: 130, stdout: "" };
        const config = await this.readConfig(cwd);
        onLine(`Read ${config.resources.length} resources and ${config.outputs.length} outputs (simulated).`);
        onLine("Success! The configuration is valid.");
        return { exitCode: 0, stdout: "" };
      }
      case "plan":
        return this.plan(projectId, cwd, command.destroy, command.planFile, signal, onLine);
      case "apply":
        return this.apply(projectId, cwd, command.planFile, signal, onLine);
      case "show-plan": {
        const plan = (await Bun.file(join(cwd, command.planFile)).json()) as SimPlan;
        const resource_changes = plan.changes.map((c) => ({ address: c.address, mode: "managed", type: c.type, change: terraformChange(c) }));
        return { exitCode: 0, stdout: JSON.stringify({ resource_changes }) };
      }
      case "show-state": {
        const state = await this.readState(cwd);
        const outputs = Object.fromEntries(state.outputs.map((name) => [name, { sensitive: false, value: simulatedOutput(name) }]));
        const resources = state.resources.map((r) => ({ ...withoutPassword(r), mode: "managed", name: r.address.split(".")[1] ?? "" }));
        return { exitCode: 0, stdout: JSON.stringify({ values: { outputs, root_module: { resources } } }) };
      }
    }
  }

  private async plan(projectId: string, cwd: string, destroy: boolean, planFile: string, signal: AbortSignal, onLine: (l: string) => void): Promise<TerraformResult> {
    const config = await this.readConfig(cwd);
    const state = await this.readState(cwd);
    const existing = await this.cloud.resources(projectId);
    const inCloud = (r: SimStateEntry): SimulatedResource | undefined => existing?.find((e) => sameResource(e, identityOf(r)));
    const exists = (r: SimStateEntry): boolean => !existing || !isInSomeCloud(r) || inCloud(r) !== undefined;
    const kept = new Set(state.resources.filter(exists).map((r) => r.address));
    const inConfig = new Set(config.resources.map((r) => r.address));
    const needed: SimChange[] = destroy
      ? state.resources.map((r) => ({ ...withoutPassword(r), action: "delete" as const }))
      : [
          ...config.resources.filter((r) => !kept.has(r.address)).map((r) => ({ ...r, action: config.importedAddresses.has(r.address) ? ("adopt" as const) : ("create" as const) })),
          ...state.resources.filter((r) => inConfig.has(r.address) && inCloud(r)?.changed).map((r) => ({ ...withoutPassword(r), action: "update" as const })),
          ...state.resources.filter((r) => !inConfig.has(r.address)).map((r) => ({ ...withoutPassword(r), action: "delete" as const })),
        ];
    const isAdoptionRetry = config.importedAddresses.size > 0;
    const { changes, failing } = isAdoptionRetry ? await this.withAskedChanges(needed, state) : { changes: needed, failing: null };
    onLine(ui("Terraform 1.17 (simulated)", { type: "version" }));
    if (failing !== null) {
      onLine(errorLine({ summary: `simulated failure planning ${failing}`, detail: "Its address is in adoptPlan, so the simulation can't make the plan." }, failing));
      return { exitCode: 1, stdout: "" };
    }
    if (!isAdoptionRetry && (await this.cloud.failsPlan())) {
      onLine(errorLine({ summary: "simulated failure planning", detail: "failPlan is true, so the simulation can't make the plan." }));
      return { exitCode: 1, stdout: "" };
    }
    for (const c of changes) {
      await sleep(this.stepMs / 6, signal);
      if (signal.aborted) return { exitCode: 130, stdout: "" };
      onLine(ui(`${c.address}: Plan to ${c.action === "adopt" ? "import" : c.action}`, { type: "planned_change" }));
    }
    const count = (...actions: ChangeAction[]): number => changes.filter((c) => actions.includes(c.action)).length;
    const imported = count("adopt");
    onLine(
      ui(`Plan: ${imported ? `${imported} to import, ` : ""}${count("create", "replace")} to add, ${count("update")} to change, ${count("delete", "replace")} to destroy.`, { type: "change_summary" }),
    );
    const plan: SimPlan = { ...(isAdoptionRetry ? { isAdoptionRetry } : {}), changes, outputs: destroy ? [] : config.outputs, prior_state: { resources: state.resources } };
    await Bun.write(join(cwd, planFile), JSON.stringify(plan));
    return { exitCode: 0, stdout: "" };
  }

  private async withAskedChanges(needed: readonly SimChange[], state: SimState): Promise<{ changes: SimChange[]; failing: string | null }> {
    const asked = await this.cloud.adoptPlanChanges();
    const imported = needed.filter((c) => c.action === "adopt");
    const trackedOrImported = new Map<string, MaybeNamedResource>([...state.resources.map(withoutPassword), ...imported].map((r) => [r.address, r]));
    const failing = [...asked].flatMap(([address, change]) => (change === "fail" && trackedOrImported.has(address) ? [address] : [])).sort()[0] ?? null;
    let changes = [...needed];
    for (const [address, change] of asked) {
      const resource = trackedOrImported.get(address);
      if (!resource || change === "fail" || (change === "omit" && !imported.some((c) => c.address === address))) continue;
      changes = changes.filter((c) => c.address !== address);
      if (change !== "omit") changes.push({ ...resource, action: change });
    }
    return { changes, failing };
  }

  private async backUpState(cwd: string): Promise<void> {
    const file = this.stateFile(cwd);
    if (await Bun.file(file).exists()) await copyFile(file, `${file}.backup`);
  }

  private async apply(projectId: string, cwd: string, planFile: string, signal: AbortSignal, onLine: (l: string) => void): Promise<TerraformResult> {
    const plan = (await Bun.file(join(cwd, planFile)).json()) as SimPlan;
    const state = await this.readState(cwd);
    const project: SimulatedProject = { id: projectId, slug: await this.projectSlug(cwd) };
    if (plan.changes.length) await this.backUpState(cwd);
    state.resources = state.resources.map((r) => ({ ...r, name: nameOf(r) }));
    await this.cloud.startWith(project, state.resources.filter(isInSomeCloud).map((r) => ({ address: r.address, ...identityOf(r) })));
    let failed = false;
    let someNeverEnds = false;
    for (const c of plan.changes) {
      if (signal.aborted) break;
      const hook = { resource: { addr: c.address, resource_type: c.type }, action: c.action };
      onLine(ui(`${c.address}: ${VERB[c.action]}...`, { type: "apply_start", hook }));
      await sleep(this.stepMs / 2, signal);
      if (!signal.aborted && this.stepMs > 0)
        onLine(ui(`${c.address}: Still ${VERB[c.action].toLowerCase()}... [10s elapsed]`, { type: "apply_progress", hook: { ...hook, elapsed_seconds: 10 } }));
      await sleep(this.stepMs / 2, signal);
      const problem = (plan.isAdoptionRetry ? await this.retryProblem(c.address) : null) ?? (await this.applyChange(project, c, state));
      if (problem === NEVER_ENDS) {
        someNeverEnds = true;
        continue;
      }
      if (problem) {
        failed = true;
        await this.writeState(cwd, state);
        onLine(ui(`${c.address}: ${VERB[c.action]} errored`, { type: "apply_errored", hook }));
        onLine(errorLine(problem, c.address));
        continue;
      }
      await this.writeState(cwd, state);
      onLine(ui(`${c.address}: ${DONE[c.action]} complete after 1s (simulated)`, { type: "apply_complete", hook }));
    }
    if (someNeverEnds) await untilAborted(new Promise<never>(() => undefined), signal).catch(() => undefined);
    state.outputs = state.resources.length ? plan.outputs : [];
    await this.writeState(cwd, state);
    if (signal.aborted) {
      onLine("Interrupt received. Gracefully shutting down... (simulated)");
      return { exitCode: 1, stdout: "" };
    }
    onLine(ui(failed ? "Apply finished with errors." : `Apply complete! Resources: ${plan.changes.length} changed.`, { type: "change_summary" }));
    return { exitCode: failed ? 1 : 0, stdout: "" };
  }

  private async retryProblem(address: string): Promise<ChangeResult> {
    switch (await this.cloud.retryFailure(address)) {
      case "conflict":
        return conflictOf(address);
      case "failed":
        return { summary: `simulated failure adopting ${address}`, detail: "Its address is in failRetry, so the simulation makes it fail." };
      case "wait":
        return NEVER_ENDS;
      case null:
        return null;
    }
  }

  private async applyChange(project: SimulatedProject, change: SimChange, state: SimState): Promise<ChangeResult> {
    const { address, type, action } = change;
    const failure = (detail: string): SimProblem => ({ summary: `simulated failure creating ${address}`, detail });
    const wanted = { address, type, name: change.fixedName ?? newSimulatedName(address) };
    if (action === "adopt") {
      this.untrack(state, address);
      await this.cloud.adopt(project, wanted);
      state.resources.push(wanted);
      return null;
    }
    if (action === "delete" && (await this.cloud.failsDelete(address)))
      return { summary: `simulated failure deleting ${address}`, detail: "Its address is in failDelete, so the simulation makes it fail." };
    if (FAILING.test(address)) return failure("The block name contains 'fail', so the simulation makes it fail.");
    const tracked = state.resources.find((r) => r.address === address);
    if (action === "update") {
      if (tracked) await this.cloud.restore(project.id, identityOf(tracked));
      return null;
    }
    if (action === "delete") {
      await this.store?.deleted(project.id, change);
      if (tracked && isInSomeCloud(tracked)) await this.cloud.remove(project.id, identityOf(tracked));
      this.untrack(state, address);
      return null;
    }
    this.untrack(state, address);
    const refused = await this.creationFailures(address);
    if (refused) return refused;
    const trouble = await this.cloud.creationTrouble(address);
    if (trouble === "failCreate") return failure("Its address is in failCreate, so the simulation makes it fail.");
    if (!isInSomeCloud(wanted)) {
      state.resources.push(wanted);
      return null;
    }
    const existing = await this.cloud.resources(project.id);
    if (existing?.some((e) => sameResource(e, wanted))) return conflictOf(address);
    await this.cloud.add(project, wanted);
    if (trouble === "loseCreate") return failure("Its address is in loseCreate, so the simulation creates it and then fails.");
    if (trouble === "waitCreate") return NEVER_ENDS;
    if (LEFT_OUTSIDE_THE_STATE.test(address)) return failure("The block name contains 'orphan', so the simulation creates it and then fails.");
    state.resources.push(wanted);
    return null;
  }

  private untrack(state: SimState, address: string): void {
    state.resources = state.resources.filter((r) => r.address !== address);
  }

  private async projectSlug(cwd: string): Promise<string> {
    const variables = await Bun.file(join(cwd, "variables.tf")).text().catch(() => "");
    return PROJECT_SLUG.exec(variables)?.[1] ?? DEFAULT_PROJECT;
  }

  private async readConfig(cwd: string): Promise<SimConfig> {
    const resources: MaybeNamedResource[] = [];
    const outputs: string[] = [];
    const importedAddresses = new Set<string>();
    for (const name of (await readdir(cwd)).filter((n) => n.endsWith(".tf")).sort()) {
      const content = await Bun.file(join(cwd, name)).text();
      const fixedNames = new Map(scanResources([{ content }]).map((r) => [r.address, fixedSimulatedName(r)]));
      for (const [, body = ""] of content.matchAll(IMPORT)) {
        const target = IMPORT_TARGET.exec(body)?.[1];
        if (target) importedAddresses.add(target);
      }
      for (const line of content.split("\n")) {
        const r = RESOURCE.exec(line);
        if (r) {
          const address = `${r[1]}.${r[2]}`;
          const fixedName = fixedNames.get(address);
          resources.push({ address, type: r[1] ?? "", ...(fixedName ? { fixedName } : {}) });
        }
        const o = OUTPUT.exec(line);
        if (o?.[1]) outputs.push(o[1]);
      }
    }
    return { resources, outputs, importedAddresses };
  }

  private async providers(cwd: string): Promise<string[]> {
    const versions = await Bun.file(join(cwd, "versions.tf")).text().catch(() => "");
    return versions.split("\n").flatMap((line) => PROVIDER_SOURCE.exec(line)?.[1] ?? []);
  }

  private stateFile(cwd: string): string {
    return join(cwd, "..", "..", SIMULATED_STATE_FILE);
  }

  private async readState(cwd: string): Promise<SimState> {
    const raw = (await Bun.file(this.stateFile(cwd)).json().catch(() => null)) as SimState | null;
    return raw ?? { resources: [], outputs: [] };
  }

  private async writeState(cwd: string, state: SimState): Promise<void> {
    await Bun.write(this.stateFile(cwd), JSON.stringify(state, null, 2));
  }
}
