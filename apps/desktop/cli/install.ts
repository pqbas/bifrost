import { chmod, mkdir, readdir, readlink, rename, rm, stat, symlink } from "node:fs/promises";
import { basename, join, relative } from "node:path";
import { BINARY_NAME, KEEP_VERSIONS, type AppPaths } from "./paths.js";
import { compareVersionIds } from "./versions.js";

export interface InstallResult {
  versionId: string;
  binary: string;
  copied: boolean;
  previous: string | null;
  removed: string[];
}

/** The version id Current points to, or null before the first install. */
export async function currentVersion(paths: AppPaths): Promise<string | null> {
  const target = await readlink(paths.current).catch(() => null);
  return target ? basename(target) : null;
}

/** SHA-256 of a file, streamed so a ~60 MB binary never sits in memory twice. */
export async function fileSha256(path: string): Promise<string> {
  const hasher = new Bun.CryptoHasher("sha256");
  for await (const chunk of Bun.file(path).stream()) hasher.update(chunk);
  return hasher.digest("hex");
}

/** Installed means byte-identical: same size (cheap early exit) and same SHA-256, so a corrupt or different binary is replaced. */
async function alreadyInstalled(source: string, installed: string): Promise<boolean> {
  const [sa, sb] = await Promise.all([stat(source).catch(() => null), stat(installed).catch(() => null)]);
  if (!sa?.isFile() || !sb?.isFile() || sa.size !== sb.size) return false;
  const [ha, hb] = await Promise.all([fileSha256(source), fileSha256(installed)]);
  return ha === hb;
}

/**
 * Copies the bundled binary to `Versions/<id>/bifrost` (atomic rename, so a half copy is never runnable) and
 * points Current at it. A running server keeps its own inode, so swapping Current never disturbs it, and replacing a
 * corrupt `Versions/<id>/bifrost` by rename leaves the inode a running server uses untouched.
 */
export async function installVersion(paths: AppPaths, source: string, versionId: string, protect: string[] = []): Promise<InstallResult> {
  const dir = join(paths.versionsDir, versionId);
  const binary = join(dir, BINARY_NAME);
  let copied = false;
  if (!(await alreadyInstalled(source, binary))) {
    await mkdir(dir, { recursive: true });
    const tmp = `${binary}.tmp-${process.pid}`;
    await Bun.write(tmp, Bun.file(source));
    await chmod(tmp, 0o755);
    await rename(tmp, binary);
    copied = true;
  }
  const previous = await currentVersion(paths);
  if (previous !== versionId) await pointCurrent(paths, versionId);
  const removed = await removeOldVersions(paths, [versionId, ...(previous ? [previous] : []), ...protect]);
  return { versionId, binary, copied, previous, removed };
}

/** Swaps the Current symlink in one rename, so readers see the old or the new target, never none. */
export async function pointCurrent(paths: AppPaths, versionId: string): Promise<void> {
  const tmp = `${paths.current}.tmp-${process.pid}`;
  await rm(tmp, { force: true });
  await symlink(relative(paths.serverDir, join(paths.versionsDir, versionId)), tmp);
  await rename(tmp, paths.current);
}

/** Keeps the newest KEEP_VERSIONS folders plus every protected one (current, previous, running). */
export async function removeOldVersions(paths: AppPaths, protect: string[], keep = KEEP_VERSIONS): Promise<string[]> {
  const ids = (await readdir(paths.versionsDir).catch(() => [] as string[])).filter((n) => !n.startsWith("."));
  const newestFirst = ids.sort(compareVersionIds).reverse();
  const keepSet = new Set([...newestFirst.slice(0, keep), ...protect]);
  const removed: string[] = [];
  for (const id of newestFirst) {
    if (keepSet.has(id)) continue;
    await rm(join(paths.versionsDir, id), { recursive: true, force: true });
    removed.push(id);
  }
  return removed;
}
