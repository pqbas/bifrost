import { NOT_DEPLOYED_STACK, type ProjectStack, type ProjectSync, type TerraformFile } from "@bifrost/shared";
import type { Diagram, DiagramRepository } from "../src/features/diagram/domain/model.js";
import { NEVER_DEPLOYED, NOT_DEPLOYED, type DeployedFootprint, type LastRun, type LegacyDiagramSource, type NewProject, type Project, type ProjectDeployments, type ProjectRepository } from "../src/features/projects/domain.js";
import type { Template, TemplateCatalog } from "../src/features/templates/domain.js";
import type { TerraformFileStore } from "../src/features/terraform/domain/ports.js";
import { emptyManifest, type CodeManifest, type CodeSnapshot, type DeployTarget, type FolderFiles, type HandoffWrite } from "../src/features/handoff/domain/model.js";
import type { HandoffStore } from "../src/features/handoff/domain/ports.js";
import { contentHash } from "../src/features/handoff/domain/sync.js";
import { NotFound } from "../src/shared/errors.js";
import type { KeyRef, ServiceKeyStore, StaleKey } from "../src/features/service-keys/domain/model.js";
import type { Repositories, UnitOfWork } from "../src/shared/uow.js";

export class FakeProjectRepository implements ProjectRepository {
  readonly stored = new Map<string, Project>();

  constructor(projects: Project[] = []) {
    for (const p of projects) this.stored.set(p.id, p);
  }

  async list(): Promise<Project[]> {
    return [...this.stored.values()];
  }

  async get(id: string): Promise<Project> {
    const project = this.stored.get(id);
    if (!project) throw new NotFound(`project ${id}`);
    return project;
  }

  async add(project: NewProject): Promise<Project> {
    const added = { ...project, folder: `/projects/${project.name}` };
    this.stored.set(added.id, added);
    return added;
  }

  async update(project: Project): Promise<void> {
    this.stored.set(project.id, project);
  }

  async remove(id: string): Promise<void> {
    this.stored.delete(id);
  }
}

export class FakeDiagramRepository implements DiagramRepository {
  readonly stored = new Map<string, Diagram>();

  constructor(entries: [string, Diagram][] = []) {
    for (const [id, d] of entries) this.stored.set(id, d);
  }

  async get(projectId: string): Promise<Diagram> {
    const diagram = this.stored.get(projectId);
    if (!diagram) throw new NotFound(`diagram of project ${projectId}`);
    return diagram;
  }

  async update(projectId: string, diagram: Diagram): Promise<void> {
    this.stored.set(projectId, diagram);
  }
}

export class FakeTerraformFileStore implements TerraformFileStore {
  readonly stored = new Map<string, TerraformFile[]>();

  async write(projectId: string, files: TerraformFile[]): Promise<void> {
    this.stored.set(projectId, files);
  }
}

export interface FakeProjectFiles {
  files: Record<string, string>;
  manifest: CodeManifest;
}

export class FakeHandoffStore implements HandoffStore {
  readonly stored = new Map<string, FakeProjectFiles>();
  target: DeployTarget = { region: null, account: null };

  files(projectId: string): Record<string, string> {
    return this.stored.get(projectId)?.files ?? {};
  }

  edit(projectId: string, path: string, content: string | null): void {
    const current = this.stored.get(projectId) ?? { files: {}, manifest: emptyManifest() };
    const files = { ...current.files };
    if (content === null) delete files[path];
    else files[path] = content;
    this.stored.set(projectId, { ...current, files });
  }

  async snapshot(projectId: string): Promise<CodeSnapshot> {
    const current = this.stored.get(projectId) ?? { files: {}, manifest: emptyManifest() };
    const folders: Record<string, FolderFiles> = {};
    for (const [path, content] of Object.entries(current.files)) {
      const [root, slug, ...rest] = path.split("/");
      if (root !== "code" || !slug || !rest.length) continue;
      const inner = rest.join("/");
      folders[slug] ??= {};
      if (inner !== "HANDOFF.md") folders[slug][inner] = contentHash(content);
    }
    return { projectFolder: `/projects/${projectId}`, codeFolder: `/projects/${projectId}/code`, manifest: current.manifest, folders, target: this.target };
  }

  async write(projectId: string, changes: HandoffWrite): Promise<void> {
    const files = { ...this.files(projectId) };
    for (const path of changes.deletes) delete files[path];
    for (const w of changes.writes) files[w.path] = w.content;
    this.stored.set(projectId, { files, manifest: changes.manifest });
  }
}

export class FakeLegacyDiagram implements LegacyDiagramSource {
  archived = false;

  constructor(public diagram: Diagram | null) {}

  async read(): Promise<Diagram | null> {
    return this.archived ? null : this.diagram;
  }

  async archive(): Promise<void> {
    this.archived = true;
  }
}

export class FakeUnitOfWork implements UnitOfWork {
  commits = 0;
  rollbacks = 0;

  constructor(
    public readonly projects = new FakeProjectRepository(),
    public readonly diagrams = new FakeDiagramRepository(),
    public readonly terraformFiles = new FakeTerraformFileStore(),
    public readonly handoff = new FakeHandoffStore(),
  ) {}

  async run<T>(work: (tx: Repositories) => Promise<T>): Promise<T> {
    const stores = [this.projects.stored, this.diagrams.stored, this.terraformFiles.stored, this.handoff.stored] as Map<string, unknown>[];
    const before = stores.map((s) => new Map(s));
    try {
      const result = await work({ projects: this.projects, diagrams: this.diagrams, terraformFiles: this.terraformFiles, handoff: this.handoff });
      this.commits++;
      return result;
    } catch (err) {
      stores.forEach((s, i) => {
        s.clear();
        for (const [k, v] of before[i] ?? []) s.set(k, v);
      });
      this.rollbacks++;
      throw err;
    }
  }
}

export function project(id: string, name: string, at = "2026-01-01T00:00:00.000Z"): Project {
  return { id, name, folder: `/projects/${name}`, createdAt: at, updatedAt: at };
}

export class FakeTemplateCatalog implements TemplateCatalog {
  constructor(private readonly templates: Template[] = []) {}

  async list(): Promise<Template[]> {
    return this.templates;
  }

  async get(id: string): Promise<Template | null> {
    return this.templates.find((t) => t.id === id) ?? null;
  }
}

export class FakeProjectDeployments implements ProjectDeployments {
  readonly footprints = new Map<string, DeployedFootprint>();
  readonly busy = new Set<string>();

  async footprint(project: Project): Promise<DeployedFootprint> {
    return this.footprints.get(project.id) ?? NOT_DEPLOYED;
  }

  readonly runs = new Map<string, LastRun>();

  async lastRun(project: Project): Promise<LastRun | null> {
    return this.runs.get(project.id) ?? null;
  }

  isBusy(projectId: string): boolean {
    return this.busy.has(projectId);
  }

  async sync(): Promise<ProjectSync> {
    return NEVER_DEPLOYED;
  }

  readonly stacks = new Map<string, ProjectStack>();

  async stack(project: Project): Promise<ProjectStack> {
    return this.stacks.get(project.id) ?? NOT_DEPLOYED_STACK;
  }

  withoutChecks<T>(_projectId: string, work: () => Promise<T>): Promise<T> {
    return work();
  }
}

export class MemoryKeyStore implements ServiceKeyStore {
  readonly saved = new Map<string, KeyRef & { value: string }>();

  async has(ref: KeyRef): Promise<boolean> {
    return (await this.read(ref)) !== null;
  }

  async read(ref: KeyRef): Promise<string | null> {
    const key = this.saved.get(`${ref.projectId}/${ref.nodeId}`);
    return key?.service === ref.service ? key.value : null;
  }

  async write(ref: KeyRef, value: string): Promise<void> {
    this.saved.set(`${ref.projectId}/${ref.nodeId}`, { ...ref, value });
  }

  async prune(projectId: string, stale: StaleKey): Promise<void> {
    for (const [id, key] of this.saved) if (key.projectId === projectId && stale(key)) this.saved.delete(id);
  }

  async forget(projectId: string): Promise<void> {
    await this.prune(projectId, () => true);
  }

  savedValues(): readonly string[] {
    return [...this.saved.values()].map((key) => key.value);
  }
}
