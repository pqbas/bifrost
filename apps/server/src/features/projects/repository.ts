import { join } from "node:path";
import { InvalidState, NotFound } from "#server/shared/errors.js";
import { PROJECT_FILE, writeFileAtomically, type ProjectFolders } from "#server/storage/project-folders.js";
import type { NewProject, Project, ProjectRepository } from "./domain.js";

type StoredProject = NewProject;

const isStoredProject = (v: unknown): v is StoredProject => {
  const r = v as Record<string, unknown> | null;
  return typeof r === "object" && r !== null && ["id", "name", "createdAt", "updatedAt"].every((k) => typeof r[k] === "string");
};

const toStored = ({ id, name, createdAt, updatedAt }: Project): StoredProject => ({ id, name, createdAt, updatedAt });

export class FileProjectRepository implements ProjectRepository {
  private loaded: Map<string, Project> | null = null;
  private readonly toWrite = new Map<string, Project>();
  private readonly toRemove = new Set<string>();
  private readonly createdFolders: string[] = [];

  constructor(private readonly folders: ProjectFolders) {}

  async list(): Promise<Project[]> {
    const all = await this.load();
    return [...all.values()].filter((p) => !this.toRemove.has(p.id)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async get(id: string): Promise<Project> {
    const project = (await this.load()).get(id);
    if (!project || this.toRemove.has(id)) throw new NotFound(`project ${id}`);
    return project;
  }

  async folderOf(id: string): Promise<string> {
    return (await this.get(id)).folder;
  }

  async add(project: NewProject): Promise<Project> {
    const all = await this.load();
    const folder = await this.folders.create(project.name);
    this.createdFolders.push(folder);
    const added: Project = { ...project, folder };
    all.set(added.id, added);
    this.toWrite.set(added.id, added);
    return added;
  }

  async update(project: Project): Promise<void> {
    (await this.load()).set(project.id, project);
    this.toWrite.set(project.id, project);
  }

  async remove(id: string): Promise<void> {
    this.toRemove.add(id);
    this.toWrite.delete(id);
  }

  async commit(): Promise<void> {
    for (const project of this.toWrite.values())
      await writeFileAtomically(join(project.folder, PROJECT_FILE), JSON.stringify(toStored(project), null, 2) + "\n");
    for (const id of this.toRemove) {
      const project = this.loaded?.get(id);
      if (project) await this.folders.trash(project.folder);
    }
    this.reset();
  }

  async rollback(): Promise<void> {
    for (const folder of this.createdFolders) await this.folders.removeIfEmpty(folder);
    this.reset();
  }

  private reset(): void {
    this.loaded = null;
    this.toWrite.clear();
    this.toRemove.clear();
    this.createdFolders.length = 0;
  }

  private async load(): Promise<Map<string, Project>> {
    if (this.loaded) return this.loaded;
    const projects = new Map<string, Project>();
    for (const folder of await this.folders.all()) {
      const stored: unknown = await Bun.file(join(folder, PROJECT_FILE)).json().catch(() => null);
      if (!isStoredProject(stored)) throw new InvalidState(`${join(folder, PROJECT_FILE)} is not a valid project file`);
      if (projects.has(stored.id)) throw new InvalidState(`two project folders share the id ${stored.id}`, undefined, "two project folders share the same id");
      projects.set(stored.id, { ...stored, folder });
    }
    this.loaded = projects;
    return projects;
  }
}
