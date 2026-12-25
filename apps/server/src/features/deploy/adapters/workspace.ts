import { appendFile, copyFile, mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import {
  AWS_PROFILE_PATTERN,
  AWS_REGION_PATTERN,
  type DeploySettings,
  type Deployment,
  type LogLine,
  type TerraformFile,
} from "@bifrost/shared";
import { StorageError } from "../../../shared/errors.js";
import { copyCodeTree } from "../../../storage/code-files.js";
import { writeFileAtomically } from "../../../storage/project-folders.js";
import { normalizeRun } from "../domain/pipeline.js";
import type { DeployWorkspace, StoredRun } from "../domain/ports.js";

export const DEPLOY_DIR = "deploy";
export const STATE_FILE = "terraform.tfstate";
const RUNS_DIR = "runs";
const SETTINGS_FILE = "settings.json";
const DEPLOYMENT_FILE = "deployment.json";
const RUN_FILE = "run.json";
const LOG_FILE = "log.ndjson";
const LEGACY_LOG_FILE = "log.txt";
const LOCK_FILE = ".terraform.lock.hcl";
const BACKEND_FILE = "zz_bifrost_backend.tf";
const CODE_VARS_FILE = "zz_bifrost_code.auto.tfvars";
const CODE_DIR = "code";
const CODE_VARIABLE = /^variable "code_dir"/m;
const SAFE_TF_NAME = /^[\w.-]+\.tf$/;
const RUN_ID = /^[\w-]+$/;

const backendConfig = (): string =>
  [
    "# Written by Bifrost for this deploy run: the state lives in the project's deploy folder.",
    "terraform {",
    '  backend "local" {',
    `    path = "../../${STATE_FILE}"`,
    "  }",
    "}",
    "",
  ].join("\n");

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

async function readJson(file: string): Promise<unknown> {
  const f = Bun.file(file);
  if (!(await f.exists())) return null;
  return f.json().catch(() => null);
}

function parseLogLine(text: string): LogLine[] {
  if (!text) return [];
  try {
    const parsed: unknown = JSON.parse(text);
    if (isRecord(parsed) && typeof parsed.step === "string" && typeof parsed.text === "string") return [parsed as unknown as LogLine];
  } catch {
    return [];
  }
  return [];
}

export class FileDeployWorkspace implements DeployWorkspace {
  private deployDir(folder: string): string {
    return join(folder, DEPLOY_DIR);
  }

  runDir(folder: string, runId: string): string {
    if (!RUN_ID.test(runId)) throw new StorageError(`invalid run id ${runId}`);
    return join(this.deployDir(folder), RUNS_DIR, runId);
  }

  async readSettings(folder: string): Promise<DeploySettings | null> {
    const raw = await readJson(join(this.deployDir(folder), SETTINGS_FILE));
    if (!isRecord(raw) || typeof raw.profile !== "string" || typeof raw.region !== "string") return null;
    if (!AWS_PROFILE_PATTERN.test(raw.profile) || !AWS_REGION_PATTERN.test(raw.region)) return null;
    return { profile: raw.profile, region: raw.region, reviewPlan: raw.reviewPlan === true };
  }

  async writeSettings(folder: string, settings: DeploySettings): Promise<void> {
    await mkdir(this.deployDir(folder), { recursive: true });
    await writeFileAtomically(join(this.deployDir(folder), SETTINGS_FILE), JSON.stringify(settings, null, 2) + "\n");
  }

  async createRun(folder: string, runId: string, files: TerraformFile[]): Promise<string> {
    const dir = this.runDir(folder, runId);
    try {
      await mkdir(join(dir, "build"), { recursive: true });
      for (const file of files) if (SAFE_TF_NAME.test(file.name) && file.name !== BACKEND_FILE) await Bun.write(join(dir, file.name), file.content);
      await Bun.write(join(dir, BACKEND_FILE), backendConfig());
      if (files.some((f) => CODE_VARIABLE.test(f.content))) await this.snapshotCode(folder, dir);
      const lock = join(this.deployDir(folder), LOCK_FILE);
      if (await Bun.file(lock).exists()) await copyFile(lock, join(dir, LOCK_FILE));
    } catch (err) {
      if (err instanceof StorageError) throw err;
      throw new StorageError(`the deploy run folder ${dir} cannot be prepared`);
    }
    return dir;
  }

  private async snapshotCode(folder: string, dir: string): Promise<void> {
    const source = join(folder, CODE_DIR);
    await copyCodeTree(source, join(dir, CODE_DIR), CODE_DIR);
    await Bun.write(join(dir, CODE_VARS_FILE), `# Written by Bifrost: this run packages its own copy of the project's code folder.\ncode_dir = "${CODE_DIR}"\n`);
  }

  async writeRun(folder: string, run: StoredRun): Promise<void> {
    await writeFileAtomically(join(this.runDir(folder, run.id), RUN_FILE), JSON.stringify(run, null, 2) + "\n");
  }

  async latestRun(folder: string): Promise<StoredRun | null> {
    for (const id of await this.runIds(folder)) {
      const run = await this.readRun(folder, id);
      if (run) return run;
    }
    return null;
  }

  async listRuns(folder: string): Promise<StoredRun[]> {
    const runs = await Promise.all((await this.runIds(folder)).map((id) => this.readRun(folder, id)));
    return runs.filter((r): r is StoredRun => r !== null);
  }

  async appendLog(folder: string, runId: string, lines: LogLine[]): Promise<void> {
    await appendFile(join(this.runDir(folder, runId), LOG_FILE), lines.map((l) => `${JSON.stringify(l)}\n`).join(""));
  }

  async readLog(folder: string, runId: string): Promise<LogLine[]> {
    const dir = this.runDir(folder, runId);
    const f = Bun.file(join(dir, LOG_FILE));
    if (await f.exists()) return (await f.text()).split("\n").flatMap(parseLogLine);
    const legacy = Bun.file(join(dir, LEGACY_LOG_FILE));
    if (!(await legacy.exists())) return [];
    return (await legacy.text()).replace(/\n$/, "").split("\n").map((text) => ({ step: "prepare", text, level: "info" }));
  }

  async readDeployment(folder: string): Promise<Deployment | null> {
    const raw = await readJson(join(this.deployDir(folder), DEPLOYMENT_FILE));
    return isRecord(raw) && Array.isArray(raw.resources) && Array.isArray(raw.outputs) ? (raw as unknown as Deployment) : null;
  }

  async writeDeployment(folder: string, deployment: Deployment): Promise<void> {
    await writeFileAtomically(join(this.deployDir(folder), DEPLOYMENT_FILE), JSON.stringify(deployment, null, 2) + "\n");
  }

  async keepLockFile(folder: string, runId: string): Promise<void> {
    const lock = join(this.runDir(folder, runId), LOCK_FILE);
    if (await Bun.file(lock).exists()) await copyFile(lock, join(this.deployDir(folder), LOCK_FILE));
  }

  async pruneRuns(folder: string, keep: number): Promise<void> {
    for (const id of (await this.runIds(folder)).slice(keep)) await rm(this.runDir(folder, id), { recursive: true, force: true });
  }

  private async readRun(folder: string, id: string): Promise<StoredRun | null> {
    const raw = await readJson(join(this.runDir(folder, id), RUN_FILE));
    if (!isRecord(raw) || raw.id !== id || typeof raw.status !== "string") return null;
    return normalizeRun(raw as unknown as StoredRun);
  }

  private async runIds(folder: string): Promise<string[]> {
    const names = await readdir(join(this.deployDir(folder), RUNS_DIR)).catch(() => [] as string[]);
    return names.filter((n) => RUN_ID.test(n)).sort().reverse();
  }
}
