const base = (projectId: string): string => `/api/projects/${projectId}/github`;

export const GITHUB_API = {
  status: base,
  owners: (projectId: string) => `${base(projectId)}/owners`,
  publish: (projectId: string) => `${base(projectId)}/publish`,
  pull: (projectId: string) => `${base(projectId)}/pull`,
  push: (projectId: string) => `${base(projectId)}/push`,
  collaborators: (projectId: string) => `${base(projectId)}/collaborators`,
  collaborator: (projectId: string, login: string) => `${base(projectId)}/collaborators/${login}`,
  invitation: (projectId: string, invitationId: string) => `${base(projectId)}/invitations/${invitationId}`,
} as const;

export const GITHUB_FETCH_PARAM = "fetch";

export const GITHUB_LOGIN_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
export const GITHUB_REPO_PATTERN = /^(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}$/;
export const GITHUB_DESCRIPTION_MAX = 350;

export type GhState = "ready" | "missing" | "logged-out" | "error";

export interface GitHubAccount {
  state: GhState;
  login: string | null;
  detail: string | null;
}

export type RepoVisibility = "private" | "public";

export const COLLABORATOR_PERMISSIONS = ["pull", "triage", "push", "maintain", "admin"] as const;
export type CollaboratorPermission = (typeof COLLABORATOR_PERMISSIONS)[number];
export const DEFAULT_COLLABORATOR_PERMISSION: CollaboratorPermission = "push";

export interface GitHubRepoLink {
  owner: string;
  name: string;
  url: string;
  visibility: RepoVisibility;
  branch: string;
}

export interface GitHubSync {
  ahead: number;
  behind: number;
  bifrostChanges: string[];
  otherChanges: string[];
  lastPull: string | null;
  lastPush: string | null;
  fetchedAt: string | null;
  fetchError: string | null;
}

export interface GitHubStatusResponse {
  account: GitHubAccount;
  simulated: boolean;
  suggestedName: string;
  repo: GitHubRepoLink | null;
  sync: GitHubSync | null;
}

export interface GitHubOwner {
  login: string;
  kind: "user" | "org";
}

export interface GitHubOwnersResponse {
  owners: GitHubOwner[];
}

export interface PublishRequest {
  owner: string;
  name: string;
  visibility: RepoVisibility;
  description?: string;
}

export interface GitHubCollaborator {
  login: string;
  permission: CollaboratorPermission;
}

export interface GitHubInvitation {
  id: string;
  login: string;
  permission: CollaboratorPermission;
  createdAt: string;
}

export interface CollaboratorsResponse {
  collaborators: GitHubCollaborator[];
  invitations: GitHubInvitation[];
}

export interface InviteRequest {
  username: string;
  permission?: CollaboratorPermission;
}

export interface SyncResultResponse {
  message: string;
  files: string[];
  status: GitHubStatusResponse;
}
