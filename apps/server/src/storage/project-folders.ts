import { mkdir, readdir, rename, rmdir, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import { StorageError } from "../shared/errors.js";

export const PROJECT_FILE = "project.json";
export const DIAGRAM_FILE = "diagram.json";
export const TERRAFORM_DIR = "terraform";
const TRASH_DIR = ".trash";
const FOLDER_NAME_MAX = 80;
const UNSAFE_CHARACTERS = /[/\\:*?"<>|\x00-\x1f\x7f]/g;

export function folderNameFor(projectName: string): string {
  const safe = projectName.normalize("NFC").replace(UNSAFE_CHARACTERS, "-").replace(/^[.\s]+|[.\s]+$/g, "");
  return safe.slice(0, FOLDER_NAME_MAX).trim() || "project";
}

const isMissing = (err: unknown): boolean => (err as NodeJS.ErrnoException | null)?.code === "ENOENT";
const isTaken = (err: unknown): boolean => (err as NodeJS.ErrnoException | null)?.code === "EEXIST";

export async function writeFileAtomically(file: string, content: string): Promise<void> {
  const tmp = `${file}.tmp`;
  await Bun.write(tmp, content);
  await rename(tmp, file);
}

export class ProjectFolders {
  constructor(readonly root: string) {}

  async all(): Promise<string[]> {
    let names: string[];
    try {
      names = await readdir(this.root);
    } catch (err) {
      if (isMissing(err)) return [];
      throw new StorageError(`cannot read the projects folder ${this.root}`);
    }
    const folders = names.filter((n) => !n.startsWith(".")).sort().map((n) => join(this.root, n));
    const withProjectFile = await Promise.all(folders.map(async (f) => ((await Bun.file(join(f, PROJECT_FILE)).exists()) ? f : null)));
    return withProjectFile.filter((f): f is string => f !== null);
  }

  async create(projectName: string): Promise<string> {
    const base = folderNameFor(projectName);
    try {
      await mkdir(this.root, { recursive: true });
      for (let n = 1; n < 10_000; n++) {
        const folder = join(this.root, n === 1 ? base : `${base} ${n}`);
        try {
          await mkdir(folder);
          return folder;
        } catch (err) {
          if (!isTaken(err)) throw err;
        }
      }
    } catch {
      throw new StorageError("the project folder cannot be created");
    }
    throw new StorageError("the project folder cannot be created");
  }

  async removeIfEmpty(folder: string): Promise<void> {
    await rmdir(folder).catch(() => undefined);
  }

  async trash(folder: string): Promise<string | null> {
    if (!(await stat(folder).catch(() => null))) return null;
    const trash = join(this.root, TRASH_DIR);
    try {
      await mkdir(trash, { recursive: true });
      const target = await this.freePath(trash, `${basename(folder)} ${new Date().toISOString().replace(/[:.]/g, "-")}`);
      await rename(folder, target);
      return target;
    } catch {
      throw new StorageError("the project folder cannot be moved to the trash");
    }
  }

  private async freePath(parent: string, name: string): Promise<string> {
    for (let n = 1; ; n++) {
      const path = join(parent, n === 1 ? name : `${name} ${n}`);
      if (!(await stat(path).catch(() => null))) return path;
    }
  }
}
