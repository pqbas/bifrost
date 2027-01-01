import { NOT_DEPLOYED_STACK, PROJECT_NAME_MAX, UNKNOWN_MISSING, type DeployKind, type Diagram, type GcpTarget, type ProjectStack, type ProjectSync, type RunStatus } from "@bifrost/shared";
import { Conflict } from "#server/shared/errors.js";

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
  /** Where its AWS resources are. Null when it has none or it is not known. */
  account: string | null;
  region: string | null;
  gcp: GcpTarget | null;
}

export interface CloudFootprint extends DeployedFootprint {
  busy: boolean;
}

export const NOT_DEPLOYED: DeployedFootprint = { resources: 0, account: null, region: null, gcp: null };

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
  sync: ProjectSync;
  stack: ProjectStack;
}

export const NEVER_CHECKED: ProjectSync = { state: null, checking: false, checkedAt: null, clouds: [] };
export const NEVER_DEPLOYED: ProjectSync = { ...NEVER_CHECKED, state: "not_deployed" };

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

const unknownStack = (resources: number): ProjectStack =>
  resources > 0 ? { state: "partially_deployed", resources, run: null, missing: UNKNOWN_MISSING } : NOT_DEPLOYED_STACK;

export function summarize(
  project: Project,
  diagram: Diagram | null,
  cloud: CloudFootprint = { ...NOT_DEPLOYED, busy: false },
  activity: ProjectActivity = NO_ACTIVITY,
  sync: ProjectSync = NEVER_DEPLOYED,
  stack: ProjectStack | null = null,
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
    sync,
    stack: { ...(stack ?? unknownStack(cloud.resources)), resources: cloud.resources },
  };
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export function describeFootprint(footprint: DeployedFootprint): string {
  const { account, region, gcp } = footprint;
  const aws = [account && `account ${account}`, region && `region ${region}`].filter(Boolean).join(", ");
  const places = [aws && `AWS (${aws})`, gcp && `Google Cloud (project ${gcp.project}, region ${gcp.region})`].filter(Boolean).join(" and ");
  return `${plural(footprint.resources, "deployed resource", "deployed resources")}${places ? ` in ${places}` : ""}`;
}

export function ensureCanDelete(project: Project, cloud: CloudFootprint, confirmation: string | null): void {
  if (cloud.busy)
    throw new Conflict(`A deploy operation is in progress for "${project.name}". Wait for it to finish or cancel it before deleting the project.`);
  if (cloud.resources > 0 && confirmation?.trim() !== project.name)
    throw new Conflict(
      `"${project.name}" has ${describeFootprint(cloud)}. Destroy them from the Deploy panel or confirm by typing the project name.`,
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
  sync(project: Project, diagram: Diagram): Promise<ProjectSync>;
  stack(project: Project, diagram: Diagram): Promise<ProjectStack>;
  withoutChecks<T>(projectId: string, work: () => Promise<T>): Promise<T>;
}

export const NO_DEPLOYMENTS: ProjectDeployments = {
  footprint: async () => NOT_DEPLOYED,
  lastRun: async () => null,
  isBusy: () => false,
  sync: async () => NEVER_DEPLOYED,
  stack: async () => NOT_DEPLOYED_STACK,
  withoutChecks: (_projectId, work) => work(),
};

export interface ProjectRepos {
  repo(project: Project): Promise<RepoRef | null>;
}

export const NO_REPOS: ProjectRepos = { repo: async () => null };

export interface LegacyDiagramSource {
  read(): Promise<Diagram | null>;
  archive(): Promise<void>;
}
