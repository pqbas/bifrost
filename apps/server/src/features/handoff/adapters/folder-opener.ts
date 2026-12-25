import { lstat, realpath } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { InvalidInput } from "../../../shared/errors.js";
import { isCodeSlug } from "../domain/model.js";
import type { FolderOpener } from "../domain/ports.js";

export type RunCommand = (command: string[]) => Promise<void>;

function openCommand(folder: string): string[] {
  if (process.platform === "darwin") return ["open", folder];
  if (process.platform === "win32") return ["explorer", folder];
  return ["xdg-open", folder];
}

const spawnDetached: RunCommand = async (command) => {
  const proc = Bun.spawn(command, { stdout: "ignore", stderr: "ignore", env: process.env });
  await proc.exited;
};

const refused = (folder: string): InvalidInput =>
  new InvalidInput(`Bifrost no abre ${folder} porque no es una carpeta real de un bloque dentro de code/ (un enlace o un archivo podría ejecutarse al abrirlo).`);

export async function verifiedBlockFolder(folder: string, codeFolder: string): Promise<string> {
  const name = basename(folder);
  if (!isCodeSlug(name) || dirname(folder) !== codeFolder) throw refused(folder);
  const entry = await lstat(folder).catch(() => null);
  const root = await lstat(codeFolder).catch(() => null);
  if (!entry?.isDirectory() || entry.isSymbolicLink() || !root?.isDirectory() || root.isSymbolicLink()) throw refused(folder);
  const realRoot = await realpath(codeFolder);
  const real = await realpath(folder);
  if (real !== join(realRoot, name)) throw refused(folder);
  return real;
}

export class SystemFolderOpener implements FolderOpener {
  constructor(private readonly run: RunCommand = spawnDetached) {}

  async open(folder: string, codeFolder: string): Promise<void> {
    await this.run(openCommand(await verifiedBlockFolder(folder, codeFolder)));
  }
}
