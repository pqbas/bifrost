import type { GitHubOwnersResponse, GitHubStatusResponse } from "@bifrost/shared";
import { readProject, requireAccount, statusOf, type GitHubDeps } from "./context.js";

export async function getStatus(deps: GitHubDeps, projectId: string, fetch: boolean): Promise<GitHubStatusResponse> {
  return statusOf(deps, await readProject(deps, projectId), fetch);
}

export async function listOwners(deps: GitHubDeps): Promise<GitHubOwnersResponse> {
  await requireAccount(deps);
  return { owners: await deps.host.owners() };
}
