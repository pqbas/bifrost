import { copyFile, mkdir } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { InvalidState } from "../shared/errors.js";
import { ProjectFolders, writeFileAtomically } from "./project-folders.js";

/**
 * Version of the on-disk layout of the projects folder (project.json, diagram.json, deploy/, code manifest).
 * Bump it only together with a migration that turns the previous format into the new one.
 */
export const DATA_FORMAT = 1;
export const FORMAT_FILE = ".bifrost-format.json";
export const BACKUPS_DIR = ".bifrost-backups";

export interface FormatMarker {
  format: number;
  writtenBy: string;
  updatedAt: string;
}

/** Turns the projects folder from format `from` into `from + 1`. It may only rewrite the files `backupFiles` lists. */
export interface Migration {
  from: number;
  describe: string;
  run(root: string, projectFolders: string[]): Promise<void>;
}

/** Forward migrations in order. Format 1 is the first one recorded, so there is none yet. */
export const MIGRATIONS: Migration[] = [];

/** Per project, the files a migration may touch. Engineer code and Terraform runs are never rewritten, so never copied. */
const BACKUP_FILES = ["project.json", "diagram.json", "deploy/settings.json", "deploy/deployment.json", "deploy/terraform.tfstate", "deploy/terraform.tfstate.backup", "code/.bifrost-code.json"];

export class DataFromNewerVersion extends InvalidState {}

export type FormatResult = { status: "current" | "created"; format: number } | { status: "migrated"; from: number; format: number; backup: string };

export interface FormatOptions {
  appVersion: string;
  migrations?: Migration[];
  current?: number;
  now?: () => Date;
}

async function readMarker(root: string): Promise<FormatMarker | null> {
  const raw = (await Bun.file(join(root, FORMAT_FILE)).json().catch(() => null)) as Partial<FormatMarker> | null;
  return raw && Number.isInteger(raw.format) ? (raw as FormatMarker) : null;
}

const writeMarker = (root: string, format: number, appVersion: string, now: Date): Promise<void> =>
  writeFileAtomically(join(root, FORMAT_FILE), `${JSON.stringify({ format, writtenBy: appVersion, updatedAt: now.toISOString() }, null, 2)}\n`);

async function backup(root: string, folders: string[], target: string): Promise<void> {
  await mkdir(target, { recursive: true });
  await copyFile(join(root, FORMAT_FILE), join(target, FORMAT_FILE)).catch(() => undefined);
  for (const folder of folders) {
    for (const file of BACKUP_FILES) {
      const source = join(folder, file);
      if (!(await Bun.file(source).exists())) continue;
      const dest = join(target, relative(root, source));
      await mkdir(dirname(dest), { recursive: true });
      await copyFile(source, dest);
    }
  }
}

/**
 * Run on every start before anything reads projects. A folder written by a newer Bifrost is refused, never
 * rewritten; an older one is backed up and migrated forward one step at a time, the marker following each step.
 */
export async function ensureDataFormat(root: string, options: FormatOptions): Promise<FormatResult> {
  const current = options.current ?? DATA_FORMAT;
  const migrations = options.migrations ?? MIGRATIONS;
  const now = options.now ?? (() => new Date());
  const marker = await readMarker(root);
  const found = marker?.format ?? 1;
  if (found > current)
    throw new DataFromNewerVersion(
      `Tus proyectos en ${root} los guardó una versión más nueva de Bifrost (${marker?.writtenBy ?? "desconocida"}, formato ${found}). Esta versión entiende hasta el formato ${current}. Abre la versión más nueva para no perder datos.`,
    );
  if (found === current) {
    if (!marker) {
      await mkdir(root, { recursive: true });
      await writeMarker(root, current, options.appVersion, now());
      return { status: "created", format: current };
    }
    return { status: "current", format: current };
  }
  const folders = await new ProjectFolders(root).all();
  const target = join(root, BACKUPS_DIR, `format-${found}-${now().toISOString().replace(/[:.]/g, "-")}`);
  await backup(root, folders, target);
  for (let format = found; format < current; format++) {
    const step = migrations.find((m) => m.from === format);
    if (!step) throw new InvalidState(`no migration from data format ${format}; the backup is in ${target}`);
    await step.run(root, folders);
    await writeMarker(root, format + 1, options.appVersion, now());
  }
  return { status: "migrated", from: found, format: current, backup: target };
}
