import type { Diagram } from "./diagram.js";
import type { BlockKind } from "./blocks.js";
import type { DeployKind, RunStatus } from "./deploy.js";

export const API = {
  health: "/api/health",
  projects: "/api/projects",
  project: (id: string) => `/api/projects/${id}`,
  templates: "/api/templates",
  diagram: (projectId: string) => `/api/projects/${projectId}/diagram`,
  diagramChanges: (projectId: string) => `/api/projects/${projectId}/diagram/changes`,
  diagramEvents: (projectId: string) => `/api/projects/${projectId}/diagram/events`,
  terraform: (projectId: string) => `/api/projects/${projectId}/terraform`,
  handoff: (projectId: string) => `/api/projects/${projectId}/handoff`,
  handoffZip: (projectId: string) => `/api/projects/${projectId}/handoff.zip`,
  handoffOpen: (projectId: string, nodeId: string) => `/api/projects/${projectId}/handoff/${nodeId}/open`,
} as const;

export const PROJECT_NAME_MAX = 80;

export interface ProjectResponse {
  id: string;
  name: string;
  folder: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectCloudResponse {
  resources: number;
  account: string | null;
  region: string | null;
  busy: boolean;
}

export interface ProjectLastRunResponse {
  kind: DeployKind;
  status: RunStatus;
  at: string;
}

export interface ProjectRepoResponse {
  owner: string;
  name: string;
  url: string;
}

export interface ProjectSummaryResponse extends ProjectResponse {
  editedAt: string;
  blocks: number;
  connections: number;
  cloud: ProjectCloudResponse;
  lastRun: ProjectLastRunResponse | null;
  repo: ProjectRepoResponse | null;
}

export const DELETE_CONFIRM_PARAM = "confirm";

export interface ProjectListResponse {
  root: string;
  projects: ProjectSummaryResponse[];
}

export interface RenameProjectRequest {
  name: string;
}

export interface CreateProjectRequest extends RenameProjectRequest {
  template?: string;
}

export interface TemplateResponse {
  id: string;
  name: string;
  description: string;
  kinds: BlockKind[];
  blocks: number;
  connections: number;
}

export interface TemplateListResponse {
  templates: TemplateResponse[];
}

export interface HealthResponse {
  status: "ok";
  version: string;
  build: string;
}

export type GetDiagramResponse = Diagram;
export type PutDiagramRequest = Diagram;
export interface PutDiagramResponse {
  ok: true;
  updatedAt: string;
}
export interface ErrorResponse {
  error: string;
  code?: string;
}

export interface TerraformRange {
  start: number;
  end: number;
  nodeIds: string[];
  edgeIds: string[];
}

export interface TerraformFile {
  name: string;
  content: string;
  ranges: TerraformRange[];
}

export interface TerraformWarning {
  message: string;
  nodeIds: string[];
  edgeIds: string[];
  /** True for wires with no AWS equivalent: deploying would leave connections on the diagram that do not exist in AWS. */
  blocksDeploy: boolean;
}

/** Warnings that must be fixed before a deploy can start. Destroy ignores them. */
export const deployBlockers = (warnings: readonly TerraformWarning[]): TerraformWarning[] => warnings.filter((w) => w.blocksDeploy);

export interface TerraformResponse {
  files: TerraformFile[];
  warnings: TerraformWarning[];
}
