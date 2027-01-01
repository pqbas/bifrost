import { rm } from "node:fs/promises";
import { join } from "node:path";
import type { TerraformFile } from "@bifrost/shared";
import { defaultServerLog, type ServerLog } from "../../../log/server-log.js";
import { readStored } from "../../../storage/json-file.js";
import { TERRAFORM_DIR,writeFileAtomically } from "../../../storage/project-folders.js";
import type { TerraformFileStore } from "../domain/ports.js";

const MANIFEST = ".bifrost-generated.json";
const SAFE_FILE_NAME = /^[\w.-]+\.tf$/;

export type LocateProjectFolder = (projectId: string) => Promise<string>;

const parseNames = (raw: unknown): string[] | null =>
  Array.isArray(raw) ? raw.filter((n): n is string => typeof n === "string" && SAFE_FILE_NAME.test(n)) : null;

export class FileTerraformFileStore implements TerraformFileStore {
  private readonly staged = new Map<string, TerraformFile[]>();

  constructor(
    private readonly locate: LocateProjectFolder,
    private readonly log: ServerLog = defaultServerLog,
  ) {}

  async write(projectId: string, files: TerraformFile[]): Promise<void> {
    await this.locate(projectId);
    this.staged.set(projectId, files);
  }

  async commit(): Promise<void> {
    for (const [projectId, files] of this.staged) {
      const dir = join(await this.locate(projectId), TERRAFORM_DIR);
      const names = files.map((f) => f.name).filter((n) => SAFE_FILE_NAME.test(n));
      for (const file of files) if (SAFE_FILE_NAME.test(file.name)) await writeFileAtomically(join(dir, file.name), file.content);
      for (const stale of await this.previouslyGenerated(dir)) if (!names.includes(stale)) await rm(join(dir, stale), { force: true });
      await writeFileAtomically(join(dir, MANIFEST), JSON.stringify(names) + "\n");
    }
    this.staged.clear();
  }

  rollback(): void {
    this.staged.clear();
  }

  private async previouslyGenerated(dir: string): Promise<string[]> {
    return (await readStored(join(dir, MANIFEST), parseNames, (message) => this.log.warn("terraform", message))) ?? [];
  }
}
