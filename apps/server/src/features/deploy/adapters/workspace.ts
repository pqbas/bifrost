import { appendFile, copyFile, mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { DeploySettings, Deployment, LogLine, TerraformFile } from "@bifrost/shared";
import { defaultServerLog, type ServerLog } from "../../../log/server-log.js";
import { StorageError } from "../../../shared/errors.js";
import { copyCodeTree } from "../../../storage/code-files.js";
import { readJsonFile, readStored, UNEXPECTED_FORMAT } from "../../../storage/json-file.js";
import { writeFileAtomically } from "../../../storage/project-folders.js";
import { storedAwsTarget } from "../aws/domain/target.js";
import type { CloudRecord, SavedCheck } from "../check/domain/model.js";
import { parseCloudRecord, parseSavedCheck } from "../check/domain/stored.js";
import { storedGcpIdentity,storedGcpTarget } from "../google/domain/target.js";
import { normalizeRun } from "../domain/pipeline.js";
import type { DeployWorkspace, RunHistory, StoredRun } from "../domain/ports.js";
import { isStoredRun } from "../domain/stored-run.js";

export const DEPLOY_DIR = "deploy";
export const STATE_FILE = "terraform.tfstate";
export const RUNS_DIR = "runs";
export const SETTINGS_FILE = "settings.json";
export const DEPLOYMENT_FILE = "deployment.json";
const CLOUD_RECORD_FILE = "cloud-record.json";
const CLOUD_CHECK_FILE = "cloud-check.json";
const RUN_FILE = "run.json";
const LOG_FILE = "log.ndjson";
const LEGACY_LOG_FILE = "log.txt";
export const LOCK_FILE = ".terraform.lock.hcl";
const BACKEND_FILE = "zz_bifrost_backend.tf";
const ADOPTION_FILE = "zz_bifrost_adopt.tf";
const OWN_FILES: ReadonlySet<string> = new Set([BACKEND_FILE, ADOPTION_FILE]);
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

function parseSettings(raw: unknown): DeploySettings | null {
  if (!isRecord(raw)) return null;
  const aws = storedAwsTarget(raw);
  return aws && { ...aws, gcp: storedGcpTarget(raw.gcp), reviewPlan: raw.reviewPlan === true };
}

function parseDeployment(raw: unknown): Deployment | null {
  if (!isRecord(raw) || !Array.isArray(raw.resources) || !Array.isArray(raw.outputs)) return null;
  return { ...(raw as unknown as Deployment), gcp: storedGcpIdentity(raw.gcp) };
}

function parseRun(raw: unknown, id: string): StoredRun | null {
  try {
    return isStoredRun(raw, id) ? normalizeRun(raw) : null;
  } catch {
    return null;
  }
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
  constructor(private readonly log: ServerLog = defaultServerLog) {}

  private readonly warn = (message: string): void => this.log.warn("deploy", message);

  private deployDir(folder: string): string {
    return join(folder, DEPLOY_DIR);
  }

  runDir(folder: string, runId: string): string {
    if (!RUN_ID.test(runId)) throw new StorageError(`invalid run id ${runId}`);
    return join(this.deployDir(folder), RUNS_DIR, runId);
  }

  async readSettings(folder: string): Promise<DeploySettings | null> {
    return readStored(join(this.deployDir(folder), SETTINGS_FILE), parseSettings, this.warn);
  }

  async writeSettings(folder: string, settings: DeploySettings): Promise<void> {
    await mkdir(this.deployDir(folder), { recursive: true });
    await writeFileAtomically(join(this.deployDir(folder), SETTINGS_FILE), JSON.stringify(settings, null, 2) + "\n");
  }

  async createRun(folder: string, runId: string, files: TerraformFile[]): Promise<string> {
    const dir = this.runDir(folder, runId);
    try {
      await mkdir(join(dir, "build"), { recursive: true });
      for (const file of files) if (SAFE_TF_NAME.test(file.name) && !OWN_FILES.has(file.name)) await Bun.write(join(dir, file.name), file.content);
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

  async writeRun(folder: string, { stepsFilledIn, ...run }: StoredRun): Promise<void> {
    const saved = stepsFilledIn ? { ...run, steps: undefined } : run;
    await writeFileAtomically(join(this.runDir(folder, run.id), RUN_FILE), JSON.stringify(saved, null, 2) + "\n");
  }

  async latestRun(folder: string): Promise<StoredRun | null> {
    for (const id of await this.runIds(folder)) {
      const run = await this.readRun(folder, id);
      if (typeof run !== "string") return run;
    }
    return null;
  }

  async listRuns(folder: string): Promise<StoredRun[]> {
    return (await this.readHistory(folder)).runs;
  }

  async readHistory(folder: string): Promise<RunHistory> {
    const ids = await this.runIds(folder);
    const read = await Promise.all(ids.map((id) => this.readRun(folder, id)));
    return {
      runs: read.filter((r): r is StoredRun => typeof r !== "string"),
      unreadable: ids.filter((_, i) => read[i] === "unreadable"),
    };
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
    return readStored(join(this.deployDir(folder), DEPLOYMENT_FILE), parseDeployment, this.warn);
  }

  async writeDeployment(folder: string, deployment: Deployment): Promise<void> {
    await writeFileAtomically(join(this.deployDir(folder), DEPLOYMENT_FILE), JSON.stringify(deployment, null, 2) + "\n");
  }

  async keepLockFile(folder: string, runId: string): Promise<void> {
    const lock = join(this.runDir(folder, runId), LOCK_FILE);
    if (await Bun.file(lock).exists()) await copyFile(lock, join(this.deployDir(folder), LOCK_FILE));
  }

  async writeAdoption(folder: string, runId: string, content: string): Promise<void> {
    await writeFileAtomically(join(this.runDir(folder, runId), ADOPTION_FILE), content);
  }

  async readRunFiles(folder: string, runId: string): Promise<TerraformFile[]> {
    const dir = this.runDir(folder, runId);
    const names = (await readdir(dir).catch(() => [] as string[])).filter((n) => SAFE_TF_NAME.test(n) && !OWN_FILES.has(n)).sort();
    return Promise.all(names.map(async (name) => ({ name, content: await Bun.file(join(dir, name)).text(), ranges: [] })));
  }

  async readCloudRecord(folder: string): Promise<CloudRecord | null> {
    return readStored(join(this.deployDir(folder), CLOUD_RECORD_FILE), parseCloudRecord, this.warn);
  }

  async writeCloudRecord(folder: string, record: CloudRecord): Promise<void> {
    await writeFileAtomically(join(this.deployDir(folder), CLOUD_RECORD_FILE), JSON.stringify(record, null, 2) + "\n");
  }

  async readCloudCheck(folder: string): Promise<SavedCheck | null> {
    return readStored(join(this.deployDir(folder), CLOUD_CHECK_FILE), parseSavedCheck, this.warn);
  }

  async writeCloudCheck(folder: string, check: SavedCheck): Promise<void> {
    await writeFileAtomically(join(this.deployDir(folder), CLOUD_CHECK_FILE), JSON.stringify(check, null, 2) + "\n");
  }

  async pruneRuns(folder: string, keep: number, alsoKeep: readonly string[]): Promise<void> {
    const old = (await this.runIds(folder)).slice(keep).filter((id) => !alsoKeep.includes(id));
    for (const id of old) await rm(this.runDir(folder, id), { recursive: true, force: true });
  }

  private async readRun(folder: string, id: string): Promise<StoredRun | "absent" | "unreadable"> {
    const file = join(this.runDir(folder, id), RUN_FILE);
    const read = await readJsonFile(file);
    if (read.state === "absent") return "absent";
    const run = read.state === "json" ? parseRun(read.value, id) : null;
    if (!run) this.warn(`${file}: ${read.state === "failed" ? read.cause : UNEXPECTED_FORMAT}`);
    return run ?? "unreadable";
  }

  private async runIds(folder: string): Promise<string[]> {
    const names = await readdir(join(this.deployDir(folder), RUNS_DIR)).catch(() => [] as string[]);
    return names.filter((n) => RUN_ID.test(n)).sort().reverse();
  }
}
