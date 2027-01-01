import { mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import { CLOUD_PROVIDERS } from "@bifrost/shared";
import { sleep } from "#server/shared/abort.js";
import { writeFileAtomically } from "#server/storage/project-folders.js";
import { simulatedOutput, type SimResource, type SimulatedStore } from "#server/features/deploy/adapters/simulated-terraform.js";
import { cloudSqlErrors, cloudSqlOwnerOf, lastPart, USER_TIMEOUT } from "../domain/cloud-sql-password.js";
import type { CloudSqlPasswords, SqlPasswordPlace } from "../domain/ports.js";

type SecretVersion = { state: "enabled" | "disabled"; value: string } | { state: "destroyed" };
type PasswordByUser = Record<string, string>;

interface SimulatedSqlProject {
  secrets: Record<string, SecretVersion[]>;
  users: Record<string, PasswordByUser>;
}

type StoredProjects = Record<string, Partial<SimulatedSqlProject>>;

const FAILURE = "simulated failure";
const CONFIRMATION_LIMIT_MS = 120_000;
const INVALID_FILE = "The file of BIFROST_SIMULATED_SQL_FILE is not valid JSON.";
const UNREADABLE_FILE = "The file of BIFROST_SIMULATED_SQL_FILE can't be read.";

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isMissing = (err: unknown): boolean => err instanceof Error && "code" in err && err.code === "ENOENT";

const projectIn = (stored: StoredProjects, projectId: string): SimulatedSqlProject => ({
  secrets: stored[projectId]?.secrets ?? {},
  users: stored[projectId]?.users ?? {},
});

function parseWithoutQuotingContent(text: string): StoredProjects {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(INVALID_FILE);
  }
  if (!isRecord(parsed)) throw new Error(INVALID_FILE);
  return parsed as StoredProjects;
}

const simulatedSecret = (tfName: string): string => lastPart(simulatedOutput(`${tfName}_password_secret_name`), "/");
const simulatedInstance = (tfName: string): string => lastPart(simulatedOutput(`${tfName}_connection_name`), ":");

export class SimulatedSqlStore implements SimulatedStore {
  private memory: StoredProjects = {};
  private last: Promise<unknown> = Promise.resolve();

  constructor(private readonly file: string | null = null) {}

  async deleted(projectId: string, { address, type }: SimResource): Promise<void> {
    const name = address.slice(type.length + 1);
    if (type === "google_sql_database_instance") return this.deleteInstance(projectId, simulatedInstance(name));
    const owner = cloudSqlOwnerOf(name);
    if (owner === null) return;
    if (type === "google_secret_manager_secret_version") await this.destroyEnabledVersions(projectId, simulatedSecret(owner));
    if (type === "google_secret_manager_secret") await this.deleteSecret(projectId, simulatedSecret(owner));
  }

  latestEnabled(projectId: string, secret: string): Promise<string | null> {
    return this.inSeries(async () => {
      const version = projectIn(await this.load(), projectId).secrets[secret]?.at(-1);
      return version?.state === "enabled" ? version.value : null;
    });
  }

  addVersion(projectId: string, secret: string, value: string): Promise<void> {
    return this.change(projectId, ({ secrets }) => {
      secrets[secret] = [...(secrets[secret] ?? []), { state: "enabled", value }];
    });
  }

  setUser(projectId: string, instance: string, userName: string, value: string): Promise<void> {
    return this.change(projectId, ({ users }) => {
      users[instance] = { ...users[instance], [userName]: value };
    });
  }

  destroyEnabledVersions(projectId: string, secret: string): Promise<void> {
    return this.change(projectId, ({ secrets }) => {
      const versions = secrets[secret];
      if (versions) secrets[secret] = versions.map((v) => (v.state === "enabled" ? { state: "destroyed" } : v));
    });
  }

  deleteSecret(projectId: string, secret: string): Promise<void> {
    return this.change(projectId, ({ secrets }) => {
      delete secrets[secret];
    });
  }

  deleteInstance(projectId: string, instance: string): Promise<void> {
    return this.change(projectId, ({ users }) => {
      delete users[instance];
    });
  }

  private change(projectId: string, update: (project: SimulatedSqlProject) => void): Promise<void> {
    return this.inSeries(async () => {
      const stored = await this.load();
      const project = projectIn(stored, projectId);
      update(project);
      await this.save({ ...stored, [projectId]: project });
    });
  }

  private inSeries<T>(work: () => Promise<T>): Promise<T> {
    const next = this.last.then(work);
    this.last = next.catch(() => undefined);
    return next;
  }

  private async load(): Promise<StoredProjects> {
    if (!this.file) return this.memory;
    const text = await readFile(this.file, "utf8").catch((err: unknown) => {
      if (isMissing(err)) return "";
      throw new Error(UNREADABLE_FILE);
    });
    return text.trim() ? parseWithoutQuotingContent(text) : {};
  }

  private async save(stored: StoredProjects): Promise<void> {
    if (!this.file) {
      this.memory = stored;
      return;
    }
    await mkdir(dirname(this.file), { recursive: true });
    await writeFileAtomically(this.file, JSON.stringify(stored, null, 2) + "\n");
  }
}

export const SQL_PASSWORD_FAILURES = ["read", "store", "user", "timeout", "wait"] as const;
export type SqlPasswordFailure = (typeof SQL_PASSWORD_FAILURES)[number];

export interface SimulatedCloudSqlOptions {
  keysFail?: boolean;
  failure?: SqlPasswordFailure | null;
}

export class SimulatedCloudSqlPasswords implements CloudSqlPasswords {
  constructor(
    private readonly google: SimulatedSqlStore,
    private readonly options: SimulatedCloudSqlOptions = {},
  ) {}

  async read({ projectId, label }: SqlPasswordPlace, secret: string): Promise<string | null> {
    if (this.options.keysFail) throw new Error(`Simulated failure storing the ${label} in ${CLOUD_PROVIDERS.gcp.label}.`);
    if (this.options.failure === "read") throw cloudSqlErrors.read(label, FAILURE);
    return this.google.latestEnabled(projectId, secret);
  }

  async store({ projectId, label }: SqlPasswordPlace, secret: string, value: string): Promise<void> {
    if (this.options.failure === "store") throw cloudSqlErrors.store(label, FAILURE);
    await this.google.addVersion(projectId, secret, value);
  }

  async setUser({ projectId, label, signal }: SqlPasswordPlace, instance: string, userName: string, value: string): Promise<void> {
    const { failure } = this.options;
    if (failure === "user") throw cloudSqlErrors.setUser(label, userName, FAILURE);
    if (failure === "wait") await sleep(CONFIRMATION_LIMIT_MS, signal);
    signal.throwIfAborted();
    if (failure === "timeout" || failure === "wait") throw cloudSqlErrors.setUser(label, userName, USER_TIMEOUT);
    await this.google.setUser(projectId, instance, userName, value);
  }
}
