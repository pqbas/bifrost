import { join } from "node:path";
import { parseDiagram } from "@bifrost/shared";
import { InvalidState, NotFound } from "../../../shared/errors.js";
import { DIAGRAM_FILE, writeFileAtomically } from "../../../storage/project-folders.js";
import type { Diagram, DiagramRepository } from "../domain/model.js";

export type LocateProjectFolder = (projectId: string) => Promise<string>;

export class FileDiagramRepository implements DiagramRepository {
  private readonly staged = new Map<string, Diagram>();

  constructor(private readonly locate: LocateProjectFolder) {}

  async get(projectId: string): Promise<Diagram> {
    const staged = this.staged.get(projectId);
    if (staged) return staged;
    const file = join(await this.locate(projectId), DIAGRAM_FILE);
    const f = Bun.file(file);
    if (!(await f.exists())) throw new NotFound(`diagram of project ${projectId}`);
    const parsed = parseDiagram(await f.json().catch(() => null));
    if (!parsed.ok) throw new InvalidState(`stored diagram ${file} is invalid: ${parsed.error}`);
    return parsed.diagram;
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
