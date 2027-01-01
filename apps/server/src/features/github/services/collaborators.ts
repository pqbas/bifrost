import type { CollaboratorPermission, CollaboratorsResponse } from "@bifrost/shared";
import { InvalidInput } from "../../../shared/errors.js";
import type { RepoLink } from "../domain/model.js";
import { readProject, requireAccount, requireLink, type GitHubDeps } from "./context.js";

async function linked(deps: GitHubDeps, projectId: string): Promise<RepoLink> {
  await requireAccount(deps);
  const { project } = await readProject(deps, projectId);
  return requireLink(deps, project.folder);
}

async function listFor(deps: GitHubDeps, link: RepoLink): Promise<CollaboratorsResponse> {
  const [collaborators, invitations] = await Promise.all([deps.host.collaborators(link.owner, link.name), deps.host.invitations(link.owner, link.name)]);
  return { collaborators, invitations };
}

export async function listCollaborators(deps: GitHubDeps, projectId: string): Promise<CollaboratorsResponse> {
  return listFor(deps, await linked(deps, projectId));
}

export async function inviteCollaborator(deps: GitHubDeps, projectId: string, login: string, permission: CollaboratorPermission): Promise<CollaboratorsResponse> {
  const owner = await requireAccount(deps);
  if (owner.toLowerCase() === login.toLowerCase()) throw new InvalidInput("no need to invite yourself: you already own the repository");
  const link = await linked(deps, projectId);
  await deps.host.invite(link.owner, link.name, login, permission);
  return listFor(deps, link);
}

export async function removeCollaborator(deps: GitHubDeps, projectId: string, login: string): Promise<CollaboratorsResponse> {
  const owner = await requireAccount(deps);
  if (owner.toLowerCase() === login.toLowerCase()) throw new InvalidInput("you cannot remove yourself from the repository");
  const link = await linked(deps, projectId);
  await deps.host.removeCollaborator(link.owner, link.name, login);
  return listFor(deps, link);
}

export async function cancelInvitation(deps: GitHubDeps, projectId: string, invitationId: string): Promise<CollaboratorsResponse> {
  const link = await linked(deps, projectId);
  await deps.host.cancelInvitation(link.owner, link.name, invitationId);
  return listFor(deps, link);
}
