import {
  GITHUB_API,
  GITHUB_FETCH_PARAM,
  type CollaboratorPermission,
  type CollaboratorsResponse,
  type ErrorResponse,
  type GitHubOwnersResponse,
  type GitHubStatusResponse,
  type InviteRequest,
  type PublishRequest,
  type SyncResultResponse,
} from "@bifrost/shared";
import { apiFetch } from "../http";

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await apiFetch(path, init);
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ErrorResponse | null;
    throw new Error(body?.error ?? `${init.method ?? "GET"} ${path} falló con ${res.status}`);
  }
  return (await res.json()) as T;
}

const enc = encodeURIComponent;

export const fetchGitHubStatus = (projectId: string, fetchRemote: boolean): Promise<GitHubStatusResponse> =>
  request(`${GITHUB_API.status(enc(projectId))}${fetchRemote ? `?${GITHUB_FETCH_PARAM}=1` : ""}`);

export const fetchOwners = (projectId: string): Promise<GitHubOwnersResponse> => request(GITHUB_API.owners(enc(projectId)));

export const publishRepo = (projectId: string, body: PublishRequest): Promise<GitHubStatusResponse> =>
  request(GITHUB_API.publish(enc(projectId)), { method: "POST", body: JSON.stringify(body) });

export const pullChanges = (projectId: string): Promise<SyncResultResponse> => request(GITHUB_API.pull(enc(projectId)), { method: "POST", body: "{}" });

export const pushChanges = (projectId: string): Promise<SyncResultResponse> => request(GITHUB_API.push(enc(projectId)), { method: "POST", body: "{}" });

export const fetchCollaborators = (projectId: string): Promise<CollaboratorsResponse> => request(GITHUB_API.collaborators(enc(projectId)));

export const inviteCollaborator = (projectId: string, username: string, permission: CollaboratorPermission): Promise<CollaboratorsResponse> =>
  request(GITHUB_API.collaborators(enc(projectId)), { method: "POST", body: JSON.stringify({ username, permission } satisfies InviteRequest) });

export const removeCollaborator = (projectId: string, login: string): Promise<CollaboratorsResponse> =>
  request(GITHUB_API.collaborator(enc(projectId), enc(login)), { method: "DELETE" });

export const cancelInvitation = (projectId: string, invitationId: string): Promise<CollaboratorsResponse> =>
  request(GITHUB_API.invitation(enc(projectId), enc(invitationId)), { method: "DELETE" });
