import { PROJECT_NAME_MAX, type DeployKind, type Diagram, type RunStatus } from "@bifrost/shared";
import { Conflict } from "../../shared/errors.js";

export { PROJECT_NAME_MAX };

export const LEGACY_PROJECT_NAME = "Demo";

export interface Project {
  id: string;
  name: string;
  folder: string;
  createdAt: string;
  updatedAt: string;
}

export type NewProject = Omit<Project, "folder">;

export interface DeployedFootprint {
  resources: number;
  account: string | null;
  region: string | null;
}

export interface CloudFootprint extends DeployedFootprint {
  busy: boolean;
}

export const NOT_DEPLOYED: DeployedFootprint = { resources: 0, account: null, region: null };

export interface LastRun {
  kind: DeployKind;
  status: RunStatus;
  at: string;
}

export interface RepoRef {
  owner: string;
  name: string;
  url: string;
}

export interface ProjectActivity {
  lastRun: LastRun | null;
  repo: RepoRef | null;
}

export const NO_ACTIVITY: ProjectActivity = { lastRun: null, repo: null };

export interface ProjectSummary extends ProjectActivity {
  project: Project;
  editedAt: string;
  blocks: number;
  connections: number;
  cloud: CloudFootprint;
}

export const nameKey = (name: string): string => name.normalize("NFC").toLocaleLowerCase();

export function ensureNameIsFree(projects: Project[], name: string, renamedId?: string): void {
  if (projects.some((p) => p.id !== renamedId && nameKey(p.name) === nameKey(name)))
    throw new Conflict(`a project named "${name}" already exists`);
}

export function firstFreeName(projects: Project[], wanted: string): string {
  const taken = new Set(projects.map((p) => nameKey(p.name)));
  for (let n = 1; ; n++) {
    const name = n === 1 ? wanted : `${wanted} ${n}`;
    if (!taken.has(nameKey(name))) return name;
  }
}

export function summarize(
  project: Project,
  diagram: Diagram | null,
  cloud: CloudFootprint = { ...NOT_DEPLOYED, busy: false },
  activity: ProjectActivity = NO_ACTIVITY,
): ProjectSummary {
  const diagramTime = diagram?.updatedAt ?? "";
  return {
    project,
    editedAt: diagramTime > project.updatedAt ? diagramTime : project.updatedAt,
    blocks: diagram?.nodes.length ?? 0,
    connections: diagram?.edges.length ?? 0,
    cloud,
    lastRun: activity.lastRun,
    repo: activity.repo,
  };
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export function describeFootprint(footprint: DeployedFootprint): string {
  const where = [footprint.account && `la cuenta ${footprint.account}`, footprint.region && `la región ${footprint.region}`].filter(Boolean).join(", ");
  return `${plural(footprint.resources, "recurso desplegado", "recursos desplegados")} en AWS${where ? ` (${where})` : ""}`;
}

export function ensureCanDelete(project: Project, cloud: CloudFootprint, confirmation: string | null): void {
  if (cloud.busy)
    throw new Conflict(`Hay una operación de despliegue en curso para «${project.name}». Espera a que termine o cancélala antes de eliminar el proyecto.`);
  if (cloud.resources > 0 && confirmation?.trim() !== project.name)
    throw new Conflict(
      `«${project.name}» tiene ${describeFootprint(cloud)}. Destrúyelos desde el panel Deploy o confirma escribiendo el nombre del proyecto.`,
    );
}

export function sameDiagramContent(a: Diagram, b: Diagram): boolean {
  const content = (d: Diagram) => JSON.stringify({ nodes: d.nodes, edges: d.edges, zones: d.zones });
  return content(a) === content(b);
}

export interface ProjectRepository {
  list(): Promise<Project[]>;
  get(id: string): Promise<Project>;
  add(project: NewProject): Promise<Project>;
  update(project: Project): Promise<void>;
  remove(id: string): Promise<void>;
}

export interface ProjectDeployments {
  footprint(project: Project): Promise<DeployedFootprint>;
  lastRun(project: Project): Promise<LastRun | null>;
  isBusy(projectId: string): boolean;
}

export const NO_DEPLOYMENTS: ProjectDeployments = {
  footprint: async () => NOT_DEPLOYED,
  lastRun: async () => null,
  isBusy: () => false,
};

export interface ProjectRepos {
  repo(project: Project): Promise<RepoRef | null>;
}

export const NO_REPOS: ProjectRepos = { repo: async () => null };

export interface LegacyDiagramSource {
  read(): Promise<Diagram | null>;
  archive(): Promise<void>;
}
