import { rm } from "node:fs/promises";
import { join } from "node:path";
import type { TerraformFile } from "@bifrost/shared";
import { TERRAFORM_DIR, writeFileAtomically } from "../../../storage/project-folders.js";
import type { TerraformFileStore } from "../domain/ports.js";

const MANIFEST = ".bifrost-generated.json";
const SAFE_FILE_NAME = /^[\w.-]+\.tf$/;

export type LocateProjectFolder = (projectId: string) => Promise<string>;

async function previouslyGenerated(dir: string): Promise<string[]> {
  const names: unknown = await Bun.file(join(dir, MANIFEST)).json().catch(() => []);
  return Array.isArray(names) ? names.filter((n): n is string => typeof n === "string" && SAFE_FILE_NAME.test(n)) : [];
}

export class FileTerraformFileStore implements TerraformFileStore {
  private readonly staged = new Map<string, TerraformFile[]>();

  constructor(private readonly locate: LocateProjectFolder) {}

  async write(projectId: string, files: TerraformFile[]): Promise<void> {
    await this.locate(projectId);
    this.staged.set(projectId, files);
  }

  async commit(): Promise<void> {
    for (const [projectId, files] of this.staged) {
      const dir = join(await this.locate(projectId), TERRAFORM_DIR);
      const names = files.map((f) => f.name).filter((n) => SAFE_FILE_NAME.test(n));
      for (const file of files) if (SAFE_FILE_NAME.test(file.name)) await writeFileAtomically(join(dir, file.name), file.content);
      for (const stale of await previouslyGenerated(dir)) if (!names.includes(stale)) await rm(join(dir, stale), { force: true });
      await writeFileAtomically(join(dir, MANIFEST), JSON.stringify(names) + "\n");
    }
    this.staged.clear();
  }

  rollback(): void {
    this.staged.clear();
  }
}
