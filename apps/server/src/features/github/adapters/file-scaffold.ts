import { join } from "node:path";
import { writeFileAtomically } from "../../../storage/project-folders.js";
import type { RepoScaffold } from "../domain/ports.js";

export class FileRepoScaffold implements RepoScaffold {
  async ensureFile(folder: string, path: string, content: string): Promise<boolean> {
    const file = join(folder, path);
    if (await Bun.file(file).exists()) return false;
    await writeFileAtomically(file, content);
    return true;
  }
}
