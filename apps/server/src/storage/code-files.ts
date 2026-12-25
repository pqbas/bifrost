import { copyFile, lstat, mkdir, readdir, realpath } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { StorageError } from "../shared/errors.js";

export const IGNORED_CODE_DIRS: ReadonlySet<string> = new Set(["node_modules", ".git", "__pycache__", ".venv", "venv", ".terraform", "dist", "build"]);

export const symlinkMessage = (path: string): string =>
  `el código del proyecto tiene un enlace simbólico en ${path} y Bifrost no lo empaqueta ni lo sigue, porque podría apuntar a archivos fuera del proyecto (como tus credenciales). Reemplázalo por el archivo real o bórralo y vuelve a intentar.`;

export class UnsafeCodeLink extends StorageError {}

const isInside = (root: string, path: string): boolean => path === root || path.startsWith(`${root}${sep}`);
const shownPath = (root: string, path: string): string => relative(root, path).split(sep).join("/") || ".";

async function deepestExisting(path: string): Promise<string> {
  for (let p = path; ; p = dirname(p)) {
    if (await lstat(p).then(() => true, () => false)) return p;
    if (dirname(p) === p) return p;
  }
}

export async function assertRealPathInside(root: string, path: string): Promise<void> {
  const realRoot = await realpath(root).catch(() => root);
  const own = await lstat(path).catch(() => null);
  if (own?.isSymbolicLink()) throw new UnsafeCodeLink(symlinkMessage(shownPath(root, path)));
  const existing = await deepestExisting(path);
  const real = await realpath(existing).catch(() => null);
  if (!real || !isInside(realRoot, real)) throw new UnsafeCodeLink(symlinkMessage(shownPath(root, existing)));
}

export async function copyCodeTree(source: string, target: string, label = "code"): Promise<void> {
  const walk = async (from: string, to: string, shown: string): Promise<void> => {
    await mkdir(to, { recursive: true });
    for (const e of await readdir(from, { withFileTypes: true })) {
      const path = `${shown}/${e.name}`;
      if (e.isSymbolicLink()) throw new UnsafeCodeLink(symlinkMessage(path));
      if (e.isDirectory()) {
        if (!IGNORED_CODE_DIRS.has(e.name)) await walk(join(from, e.name), join(to, e.name), path);
      } else if (e.isFile()) await copyFile(join(from, e.name), join(to, e.name));
    }
  };
  const root = await lstat(source).catch(() => null);
  if (!root) return;
  if (root.isSymbolicLink()) throw new UnsafeCodeLink(symlinkMessage(label));
  if (root.isDirectory()) await walk(source, target, label);
}
