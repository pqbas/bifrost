import { readdirSync, readFileSync } from "node:fs";
import { chmod, lstat, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { InvalidState } from "../../../shared/errors.js";
import { formatEnvFile, parseEnvFile, type SavedKey } from "../domain/env-file.js";
import { checkProjectId, checkRef, type KeyRef, type ServiceKeyStore, type StaleKey } from "../domain/model.js";

const KEY_FILE_EXTENSION = ".env";

const missing = (err: unknown): null => {
  if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
  throw err;
};

export class EnvFileKeyStore implements ServiceKeyStore {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly dir: string) {}

  async has(ref: KeyRef): Promise<boolean> {
    return (await this.read(ref)) !== null;
  }

  async read(ref: KeyRef): Promise<string | null> {
    const { projectId, nodeId, service } = checkRef(ref);
    return (await this.load(projectId)).find((k) => k.nodeId === nodeId && k.service === service)?.value ?? null;
  }

  write(ref: KeyRef, value: string): Promise<void> {
    const { projectId, nodeId, service } = checkRef(ref);
    return this.serial(async () => {
      const others = (await this.load(projectId)).filter((k) => k.nodeId !== nodeId);
      await this.save(projectId, [...others, { nodeId, service, value }]);
    });
  }

  prune(projectId: string, stale: StaleKey): Promise<void> {
    return this.serial(async () => {
      const keys = await this.load(projectId);
      const kept = keys.filter((k) => !stale({ nodeId: k.nodeId, service: k.service }));
      if (kept.length === keys.length) return;
      await (kept.length ? this.save(projectId, kept) : rm(this.fileOf(projectId), { force: true }));
    });
  }

  forget(projectId: string): Promise<void> {
    return this.serial(() => rm(this.fileOf(projectId), { force: true }));
  }

  savedValues(): readonly string[] {
    return this.keyFiles().flatMap((name) => {
      try {
        return parseEnvFile(readFileSync(join(this.dir, name), "utf8")).map((k) => k.value);
      } catch {
        return [];
      }
    });
  }

  private keyFiles(): string[] {
    try {
      return readdirSync(this.dir, { withFileTypes: true })
        .filter((e) => e.isFile() && e.name.endsWith(KEY_FILE_EXTENSION))
        .map((e) => e.name);
    } catch (err) {
      return missing(err) ?? [];
    }
  }

  private fileOf(projectId: string): string {
    return join(this.dir, `${checkProjectId(projectId)}${KEY_FILE_EXTENSION}`);
  }

  private serial(work: () => Promise<void>): Promise<void> {
    const next = this.queue.then(work);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async load(projectId: string): Promise<SavedKey[]> {
    const file = this.fileOf(projectId);
    const info = await lstat(file).catch(missing);
    if (!info) return [];
    if (!info.isFile()) throw new InvalidState(`The key file ${file} is not a regular file, so Bifrost won't use it.`);
    const text = await readFile(file, "utf8").catch(missing);
    if (text === null) return [];
    try {
      return parseEnvFile(text);
    } catch {
      throw new InvalidState(`The key file ${file} is damaged. Delete it and save the keys again.`);
    }
  }

  private async save(projectId: string, keys: readonly SavedKey[]): Promise<void> {
    const file = this.fileOf(projectId);
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    await chmod(this.dir, 0o700);
    const tmp = `${file}.${process.pid}.tmp`;
    await rm(tmp, { force: true });
    try {
      await writeFile(tmp, formatEnvFile(keys), { mode: 0o600, flag: "wx" });
      await rename(tmp, file);
    } catch (err) {
      await rm(tmp, { force: true });
      throw err;
    }
  }
}
