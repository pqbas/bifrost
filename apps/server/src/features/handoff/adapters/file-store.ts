import type { Dirent } from "node:fs";
import { mkdir, readdir, rm, rmdir } from "node:fs/promises";
import { dirname, join, normalize, relative, sep } from "node:path";
import { CODE_DIR, HANDOFF_FILE } from "@bifrost/shared";
import { defaultServerLog, type ServerLog } from "../../../log/server-log.js";
import { StorageError } from "../../../shared/errors.js";
import { assertRealPathInside, IGNORED_CODE_DIRS } from "../../../storage/code-files.js";
import { isAbsent, readFailure, readStored } from "../../../storage/json-file.js";
import { writeFileAtomically } from "../../../storage/project-folders.js";
import { emptyManifest, isCodeSlug, MANIFEST_FILE, MANIFEST_VERSION, type CodeManifest, type CodeSnapshot, type FolderFiles, type HandoffWrite } from "../domain/model.js";
import type { BundleFile, DeployTargets, HandoffFiles, HandoffStore } from "../domain/ports.js";
import { contentHash } from "../domain/sync.js";

export type LocateProjectFolder = (projectId: string) => Promise<string>;

const MAX_FILES_PER_FOLDER = 2000;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function parseManifest(raw: unknown): CodeManifest | null {
  if (!isRecord(raw) || raw.version !== MANIFEST_VERSION || !isRecord(raw.blocks)) return null;
  const blocks: CodeManifest["blocks"] = {};
  for (const [id, entry] of Object.entries(raw.blocks)) {
    if (!isRecord(entry) || typeof entry.slug !== "string" || !isCodeSlug(entry.slug) || typeof entry.kind !== "string" || !isRecord(entry.starter)) continue;
    const starter = Object.fromEntries(Object.entries(entry.starter).filter((e): e is [string, string] => typeof e[1] === "string"));
    blocks[id] = { slug: entry.slug, kind: entry.kind as CodeManifest["blocks"][string]["kind"], starter };
  }
  return { version: MANIFEST_VERSION, blocks };
}

async function listFolder(dir: string, log: ServerLog): Promise<Dirent[] | null> {
  try {
    return await readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (!isAbsent(err)) log.warn("handoff", `${dir}: ${readFailure(err)}`);
    return null;
  }
}

async function listFiles(root: string, skipHandoff: boolean, log: ServerLog): Promise<string[]> {
  const out: string[] = [];
  const walk = async (dir: string): Promise<void> => {
    const entries = (await listFolder(dir, log)) ?? [];
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (out.length >= MAX_FILES_PER_FOLDER) return;
      if (e.name.startsWith(".") || IGNORED_CODE_DIRS.has(e.name)) continue;
      const path = join(dir, e.name);
      if (e.isDirectory()) await walk(path);
      else if (e.isFile()) out.push(relative(root, path).split(sep).join("/"));
    }
  };
  await walk(root);
  return skipHandoff ? out.filter((f) => f !== HANDOFF_FILE) : out;
}

async function safePath(folder: string, path: string): Promise<string> {
  const full = normalize(join(folder, path));
  const allowed = path === HANDOFF_FILE || path.startsWith(`${CODE_DIR}/`);
  if (!allowed || !full.startsWith(`${normalize(folder)}${sep}`) || path.includes("..")) throw new StorageError(`unsafe handoff path ${path}`);
  await assertRealPathInside(folder, full);
  return full;
}

async function removeEmptyParents(file: string, stopAt: string, log: ServerLog): Promise<void> {
  for (let dir = dirname(file); dir.startsWith(`${stopAt}${sep}`); dir = dirname(dir)) {
    const left = await listFolder(dir, log);
    if (!left || left.length) return;
    await rmdir(dir).catch(() => undefined);
  }
}

export class FileHandoffStore implements HandoffStore {
  private readonly staged = new Map<string, HandoffWrite>();

  constructor(
    private readonly locate: LocateProjectFolder,
    private readonly targets: DeployTargets,
    private readonly log: ServerLog = defaultServerLog,
  ) {}

  async snapshot(projectId: string): Promise<CodeSnapshot> {
    const projectFolder = await this.locate(projectId);
    const codeFolder = join(projectFolder, CODE_DIR);
    await assertRealPathInside(projectFolder, codeFolder);
    const warn = (message: string): void => this.log.warn("handoff", message);
    const manifest = (await readStored(join(codeFolder, MANIFEST_FILE), parseManifest, warn)) ?? emptyManifest();
    const folders: Record<string, FolderFiles> = {};
    const slugs = ((await listFolder(codeFolder, this.log)) ?? []).filter((e) => e.isDirectory() && isCodeSlug(e.name));
    for (const dir of slugs) {
      const root = join(codeFolder, dir.name);
      const files: FolderFiles = {};
      for (const f of await listFiles(root, true, this.log)) files[f] = contentHash(new Uint8Array(await Bun.file(join(root, f)).arrayBuffer()));
      folders[dir.name] = files;
    }
    return { projectFolder, codeFolder, manifest, folders, target: await this.targets.of(projectFolder) };
  }

  async write(projectId: string, changes: HandoffWrite): Promise<void> {
    await this.locate(projectId);
    this.staged.set(projectId, changes);
  }

  async commit(): Promise<void> {
    for (const [projectId, changes] of this.staged) {
      const folder = await this.locate(projectId);
      const codeFolder = join(folder, CODE_DIR);
      try {
        await mkdir(codeFolder, { recursive: true });
        for (const path of changes.deletes) {
          const full = await safePath(folder, path);
          await rm(full, { force: true });
          await removeEmptyParents(full, codeFolder, this.log);
        }
        for (const { path, content } of changes.writes) {
          const full = await safePath(folder, path);
          const existing = Bun.file(full);
          if ((await existing.exists()) && (await existing.text()) === content) continue;
          await mkdir(dirname(full), { recursive: true });
          await writeFileAtomically(full, content);
        }
        await assertRealPathInside(folder, join(codeFolder, MANIFEST_FILE));
        await writeFileAtomically(join(codeFolder, MANIFEST_FILE), `${JSON.stringify(changes.manifest, null, 2)}\n`);
      } catch (err) {
        if (err instanceof StorageError) throw err;
        throw new StorageError(`the handoff files of project ${projectId} cannot be written`);
      }
    }
    this.staged.clear();
  }

  rollback(): void {
    this.staged.clear();
  }
}

export class FileHandoffBundle implements HandoffFiles {
  constructor(private readonly log: ServerLog = defaultServerLog) {}

  async bundle(projectFolder: string): Promise<BundleFile[]> {
    const out: BundleFile[] = [];
    const codeFolder = join(projectFolder, CODE_DIR);
    await assertRealPathInside(projectFolder, join(projectFolder, HANDOFF_FILE));
    await assertRealPathInside(projectFolder, codeFolder);
    const doc = Bun.file(join(projectFolder, HANDOFF_FILE));
    if (await doc.exists()) out.push({ path: HANDOFF_FILE, data: new Uint8Array(await doc.arrayBuffer()) });
    for (const f of await listFiles(codeFolder, false, this.log))
      out.push({ path: `${CODE_DIR}/${f}`, data: new Uint8Array(await Bun.file(join(codeFolder, f)).arrayBuffer()) });
    return out;
  }
}
