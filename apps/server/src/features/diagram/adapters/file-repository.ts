import { join } from "node:path";
import { parseDiagram } from "@bifrost/shared";
import { defaultServerLog, type ServerLog } from "../../../log/server-log.js";
import { InvalidState, NotFound } from "../../../shared/errors.js";
import { readJsonFile, UNEXPECTED_FORMAT } from "../../../storage/json-file.js";
import { DIAGRAM_FILE, writeFileAtomically } from "../../../storage/project-folders.js";
import type { Diagram, DiagramRepository } from "../domain/model.js";

export type LocateProjectFolder = (projectId: string) => Promise<string>;

export class FileDiagramRepository implements DiagramRepository {
  private readonly staged = new Map<string, Diagram>();

  constructor(
    private readonly locate: LocateProjectFolder,
    private readonly log: ServerLog = defaultServerLog,
  ) {}

  async get(projectId: string): Promise<Diagram> {
    const staged = this.staged.get(projectId);
    if (staged) return staged;
    const file = join(await this.locate(projectId), DIAGRAM_FILE);
    const read = await readJsonFile(file);
    if (read.state === "failed") this.log.warn("diagram", `${file}: ${read.cause}`);
    if (read.state === "absent" || (read.state === "failed" && !(await Bun.file(file).exists()))) throw new NotFound(`diagram of project ${projectId}`);
    const parsed = parseDiagram(read.state === "json" ? read.value : null);
    if (parsed.ok) return parsed.diagram;
    if (read.state === "json") this.log.warn("diagram", `${file}: ${UNEXPECTED_FORMAT}`);
    throw new InvalidState(`stored diagram ${file} is invalid: ${parsed.error}`, undefined, `stored diagram ${file} is invalid`);
  }

  async update(projectId: string, diagram: Diagram): Promise<void> {
    await this.locate(projectId);
    this.staged.set(projectId, diagram);
  }

  async commit(): Promise<void> {
    for (const [projectId, diagram] of this.staged)
      await writeFileAtomically(join(await this.locate(projectId), DIAGRAM_FILE), JSON.stringify(diagram, null, 2) + "\n");
    this.staged.clear();
  }

  rollback(): void {
    this.staged.clear();
  }
}
