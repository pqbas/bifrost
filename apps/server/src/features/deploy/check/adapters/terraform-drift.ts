import { copyFile, mkdir, rm, rmdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { cloudOfResourceType, emptyDiagram, type CloudProvider } from "@bifrost/shared";
import { DomainError } from "#server/shared/errors.js";
import { generateTerraform } from "#server/features/terraform/domain/generate.js";
import type { TerraformCommands } from "#server/features/deploy/adapters/terraform-cli.js";
import { DEPLOY_DIR, LOCK_FILE, STATE_FILE } from "#server/features/deploy/adapters/workspace.js";
import { configKeyOf } from "#server/features/deploy/domain/addresses.js";
import type { CloudTargets } from "#server/features/deploy/domain/ports.js";
import { CloudCheckFailure } from "../domain/failures.js";
import { isRecord, parseJson, records, text, type JsonRecord } from "../domain/json.js";
import type { CloudFindings, DeclaredResource } from "../domain/model.js";
import type { CheckInput } from "../domain/ports.js";
import { addressOf, managedIn, readTerraformState } from "./terraform-state.js";

export const CHECK_DIR = ".check";
const PLAN_FILE = "check.tfplan";
const OWNER_ONLY_FOLDER = 0o700;
const OWNER_ONLY_FILE = 0o600;
const NOT_RUNNABLE: ReadonlySet<number> = new Set([126, 127]);
const QUICK_STOP = { graceMs: 5_000, termMs: 5_000 };
const TAGS_OF: Readonly<Record<CloudProvider, string>> = { aws: "tags_all", gcp: "terraform_labels" };

export const CHECK_COMMANDS = {
  init: ["init", "-input=false", "-no-color"],
  plan: ["plan", "-refresh-only", "-lock=false", "-input=false", "-no-color", "-json", `-out=${PLAN_FILE}`],
  show: ["show", "-json", "-no-color", PLAN_FILE],
} as const;

export type TerraformFailure = (output: string, exitCode: number) => CloudCheckFailure;

export interface DriftInput extends Pick<CheckInput, "projectId" | "projectName" | "folder" | "tracked" | "declared"> {
  cloud: CloudProvider;
  targets: CloudTargets;
  failure: TerraformFailure;
  isApiDisabled?: (message: string) => boolean;
}

export interface CloudDrift {
  find(input: DriftInput, signal: AbortSignal): Promise<Pick<CloudFindings, "missing" | "differs">>;
}

interface Diagnostic {
  address: string;
  message: string;
}

const canonical = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonical);
  if (isRecord(value)) return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  if (typeof value !== "string" || !/^\s*[[{]/.test(value)) return value;
  const parsed = parseJson(value);
  return parsed === null ? value : canonical(parsed);
};

function valuesAt(value: unknown, [key, ...rest]: readonly string[]): unknown[] {
  if (key === undefined) return [value ?? null];
  if (Array.isArray(value)) return value.flatMap((item) => valuesAt(item, [key, ...rest]));
  return isRecord(value) ? valuesAt(value[key], rest) : [];
}

const comparable = (value: unknown, path: string): string => JSON.stringify(canonical(valuesAt(value, path.split("."))));

export function driftOf(plan: unknown, cloud: CloudProvider, declared: readonly DeclaredResource[]): Pick<CloudFindings, "missing" | "differs"> {
  const setsOf = new Map(declared.map((r) => [r.address, r.sets]));
  const missing: string[] = [];
  const differs: string[] = [];
  for (const { address: found, change, type } of records(isRecord(plan) ? plan.resource_drift : null)) {
    const address = text(found);
    if (!isRecord(change) || !Array.isArray(change.actions) || cloudOfResourceType(text(type)) !== cloud) continue;
    if (change.actions.includes("delete")) {
      missing.push(address);
      continue;
    }
    const paths = [...(setsOf.get(configKeyOf(address)) ?? []), TAGS_OF[cloud]];
    if (change.actions.includes("update") && paths.some((path) => comparable(change.before, path) !== comparable(change.after, path))) differs.push(address);
  }
  return { missing, differs };
}

function errorsIn(lines: readonly string[]): Diagnostic[] {
  return lines.flatMap((line) => {
    const entry = parseJson(line);
    if (!isRecord(entry) || !isRecord(entry.diagnostic) || entry.diagnostic.severity !== "error") return [];
    const { address, summary, detail } = entry.diagnostic;
    return [{ address: text(address), message: `${text(summary)} ${text(detail)}` }];
  });
}

const onlyCloud = (state: JsonRecord, cloud: CloudProvider, without: ReadonlySet<string>): JsonRecord => ({
  ...state,
  outputs: {},
  check_results: null,
  resources: managedIn(state).filter((r) => cloudOfResourceType(text(r.type)) === cloud && !without.has(addressOf(r))),
});

export class TerraformDrift implements CloudDrift {
  private lastInit: Promise<unknown> = Promise.resolve();

  constructor(private readonly terraform: TerraformCommands) {}

  async find(input: DriftInput, signal: AbortSignal): Promise<Pick<CloudFindings, "missing" | "differs">> {
    const parent = join(input.folder, DEPLOY_DIR, CHECK_DIR);
    const cwd = join(parent, input.cloud);
    await rm(cwd, { recursive: true, force: true });
    if (!input.tracked.length) return { missing: [], differs: [] };
    try {
      return await this.compare(input, cwd, signal);
    } finally {
      await rm(cwd, { recursive: true, force: true });
      await rmdir(parent).catch(() => undefined);
    }
  }

  private async compare(input: DriftInput, cwd: string, signal: AbortSignal): Promise<Pick<CloudFindings, "missing" | "differs">> {
    const { cloud, tracked, declared, isApiDisabled = () => false } = input;
    const state = await readTerraformState(input.folder);
    if (!state) return { missing: [], differs: [] };
    await this.writeConfig(input, cwd);
    await this.init(input, cwd, signal);

    const withApiDisabled = new Set<string>();
    const isLeft = ({ address }: { address: string }): boolean => !withApiDisabled.has(configKeyOf(address));
    while (tracked.some(isLeft)) {
      await writeFile(join(cwd, STATE_FILE), JSON.stringify(onlyCloud(state, cloud, withApiDisabled)), { mode: OWNER_ONLY_FILE });
      const { exitCode, lines } = await this.execute(CHECK_COMMANDS.plan, input, cwd, signal);
      if (exitCode === 0) break;
      const errors = errorsIn(lines);
      const disabled = errors.filter((e) => isApiDisabled(e.message) && tracked.some((r) => configKeyOf(r.address) === configKeyOf(e.address) && isLeft(r)));
      if (!disabled.length) throw input.failure(errors.map((e) => e.message).join("\n") || lines.join("\n"), exitCode);
      for (const { address } of disabled) withApiDisabled.add(configKeyOf(address));
    }
    const withoutApi = tracked.filter((r) => !isLeft(r)).map((r) => r.address);
    if (withoutApi.length === tracked.length) return { missing: withoutApi, differs: [] };

    const { exitCode, lines } = await this.execute(CHECK_COMMANDS.show, input, cwd, signal);
    if (exitCode !== 0) throw input.failure("", exitCode);
    const drift = driftOf(parseJson(lines.join("\n")), cloud, declared);
    return { missing: [...withoutApi, ...drift.missing], differs: drift.differs };
  }

  private async writeConfig({ folder, cloud, projectId, projectName, tracked }: DriftInput, cwd: string): Promise<void> {
    await mkdir(cwd, { recursive: true, mode: OWNER_ONLY_FOLDER });
    const { files } = generateTerraform(emptyDiagram(), { projectName, clouds: [cloud], trackedTypes: tracked.map((r) => r.type), projectId });
    const needed = files.filter((f) => f.name === "versions.tf" || f.name === "variables.tf");
    await Promise.all(needed.map((f) => writeFile(join(cwd, f.name), f.content, { mode: OWNER_ONLY_FILE })));
    const lock = join(folder, DEPLOY_DIR, LOCK_FILE);
    if (await Bun.file(lock).exists()) await copyFile(lock, join(cwd, LOCK_FILE));
  }

  private async init(input: DriftInput, cwd: string, signal: AbortSignal): Promise<void> {
    const work = this.lastInit.then(() => this.execute(CHECK_COMMANDS.init, input, cwd, signal));
    this.lastInit = work.catch(() => undefined);
    const { exitCode, lines } = await work;
    if (exitCode !== 0) throw input.failure(lines.join("\n"), exitCode);
  }

  private async execute(args: readonly string[], { targets }: DriftInput, cwd: string, signal: AbortSignal): Promise<{ exitCode: number; lines: string[] }> {
    signal.throwIfAborted();
    const errorLines: string[] = [];
    const { binary } = this.terraform;
    const { exitCode, stdout } = await this.terraform
      .execute(args, { cwd, ...targets, signal, collect: true, stop: QUICK_STOP, onLine: (line) => errorLines.push(line) })
      .catch((err: unknown) => {
        throw err instanceof DomainError ? new CloudCheckFailure("tool_missing", { binary }) : err;
      });
    signal.throwIfAborted();
    if (NOT_RUNNABLE.has(exitCode)) throw new CloudCheckFailure("tool_missing", { binary });
    return { exitCode, lines: [...stdout.split("\n"), ...errorLines] };
  }
}
