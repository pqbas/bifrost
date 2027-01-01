import type { CollaboratorPermission, GitHubAccount, GitHubCollaborator, GitHubInvitation, GitHubOwner } from "@bifrost/shared";
import type { ChangedPath, CreatedRepo, Divergence, InviteOutcome, MergeOutcome, NewRepo, RepoLink } from "./model.js";

export interface GitHubHost {
  readonly simulated: boolean;
  account(refresh?: boolean): Promise<GitHubAccount>;
  owners(): Promise<GitHubOwner[]>;
  createRepo(repo: NewRepo): Promise<CreatedRepo>;
  collaborators(owner: string, name: string): Promise<GitHubCollaborator[]>;
  invitations(owner: string, name: string): Promise<GitHubInvitation[]>;
  invite(owner: string, name: string, login: string, permission: CollaboratorPermission): Promise<InviteOutcome>;
  removeCollaborator(owner: string, name: string, login: string): Promise<void>;
  cancelInvitation(owner: string, name: string, invitationId: string): Promise<void>;
}

export interface GitRepo {
  isRepo(folder: string): Promise<boolean>;
  init(folder: string, branch: string): Promise<void>;
  remote(folder: string): Promise<string | null>;
  setRemote(folder: string, url: string): Promise<void>;
  changes(folder: string): Promise<ChangedPath[]>;
  stage(folder: string, paths: readonly string[]): Promise<void>;
  commit(folder: string, message: string): Promise<boolean>;
  head(folder: string): Promise<string | null>;
  fetch(folder: string, branch: string): Promise<void>;
  divergence(folder: string, branch: string): Promise<Divergence>;
  merge(folder: string, branch: string): Promise<MergeOutcome>;
  resolveWithOurs(folder: string, paths: readonly string[]): Promise<void>;
  abortMerge(folder: string): Promise<void>;
  changedBetween(folder: string, from: string | null, to: string | null): Promise<string[]>;
  push(folder: string, branch: string): Promise<void>;
  readLink(folder: string): Promise<RepoLink | null>;
  writeLink(folder: string, link: RepoLink): Promise<void>;
}

export interface RepoScaffold {
  ensureFile(folder: string, path: string, content: string): Promise<boolean>;
}
