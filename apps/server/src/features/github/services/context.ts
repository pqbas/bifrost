import { projectSlug, type GitHubStatusResponse } from "@bifrost/shared";
import { InvalidState, Unavailable } from "../../../shared/errors.js";
import type { ProjectLocks } from "../../../shared/project-locks.js";
import type { UnitOfWork } from "../../../shared/uow.js";
import { newDiagramIfMissing } from "../../../shared/diagram.js";
import type { CodeSnapshot } from "../../handoff/domain/model.js";
import { regenerateArtifacts } from "../../artifacts/services/regenerate.js";
import type { Project } from "../../projects/domain.js";
import type { RepoLink } from "../domain/model.js";
import { classifyChanges } from "../domain/paths.js";
import type { GitHubHost, GitRepo, RepoScaffold } from "../domain/ports.js";

export interface GitHubDeps {
  uow: UnitOfWork;
  git: GitRepo;
  host: GitHubHost;
  scaffold: RepoScaffold;
  locks: ProjectLocks;
}

export interface ProjectState {
  project: Project;
  snapshot: CodeSnapshot;
}

export const now = (): string => new Date().toISOString();

export function readProject(deps: GitHubDeps, projectId: string): Promise<ProjectState> {
  return deps.uow.run(async (tx) => ({ project: await tx.projects.get(projectId), snapshot: await tx.handoff.snapshot(projectId) }));
}

export async function regenerate(deps: GitHubDeps, projectId: string): Promise<ProjectState> {
  await deps.uow.run(async (tx) => {
    const project = await tx.projects.get(projectId);
    const diagram = await tx.diagrams.get(projectId).catch(newDiagramIfMissing);
    await regenerateArtifacts(tx, projectId, project.name, diagram);
  });
  return readProject(deps, projectId);
}

export async function linkOf(deps: GitHubDeps, folder: string): Promise<RepoLink | null> {
  return (await deps.git.isRepo(folder)) ? deps.git.readLink(folder) : null;
}

export async function requireLink(deps: GitHubDeps, folder: string): Promise<RepoLink> {
  const link = await linkOf(deps, folder);
  if (!link) throw new InvalidState("este proyecto todavía no está publicado en GitHub");
  return link;
}

export async function requireAccount(deps: GitHubDeps): Promise<string> {
  const account = await deps.host.account();
  if (account.state !== "ready" || !account.login) throw new Unavailable(account.detail ?? "la CLI de GitHub (gh) no está lista");
  return account.login;
}

export async function fetchRemote(deps: GitHubDeps, folder: string, link: RepoLink): Promise<RepoLink> {
  await deps.git.fetch(folder, link.branch);
  const fetched = { ...link, fetchedAt: now() };
  await deps.git.writeLink(folder, fetched);
  return fetched;
}

export async function statusOf(deps: GitHubDeps, state: ProjectState, fetch: boolean): Promise<GitHubStatusResponse> {
  const { project, snapshot } = state;
  const base = { account: await deps.host.account(), simulated: deps.host.simulated, suggestedName: projectSlug(project.name) };
  let link = await linkOf(deps, project.folder);
  if (!link) return { ...base, repo: null, sync: null };
  let fetchError: string | null = null;
  if (fetch) {
    try {
      link = await fetchRemote(deps, project.folder, link);
    } catch (err) {
      fetchError = err instanceof Error ? err.message : String(err);
    }
  }
  const { ahead, behind } = await deps.git.divergence(project.folder, link.branch);
  const changes = classifyChanges(await deps.git.changes(project.folder), snapshot);
  return {
    ...base,
    repo: { owner: link.owner, name: link.name, url: link.url, visibility: link.visibility, branch: link.branch },
    sync: {
      ahead,
      behind,
      bifrostChanges: changes.bifrost,
      otherChanges: changes.other,
      lastPull: link.lastPull,
      lastPush: link.lastPush,
      fetchedAt: link.fetchedAt,
      fetchError,
    },
  };
}
