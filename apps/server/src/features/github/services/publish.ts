import type { GitHubStatusResponse, PublishRequest } from "@bifrost/shared";
import { Conflict, Unavailable } from "../../../shared/errors.js";
import { DEFAULT_BRANCH, type RepoLink } from "../domain/model.js";
import { GITIGNORE_FILE, inPublishedScope, README_FILE } from "../domain/paths.js";
import { GITIGNORE, readme } from "../domain/repo-files.js";
import { now, readProject, regenerate, requireAccount, statusOf, type GitHubDeps } from "./context.js";

const FIRST_COMMIT = "Entrega inicial desde Bifrost";

async function ensureUnlinked(deps: GitHubDeps, folder: string): Promise<void> {
  if (!(await deps.git.isRepo(folder))) return;
  const link = await deps.git.readLink(folder);
  if (link) throw new Conflict(`this project is already published at ${link.url}`);
  const remote = await deps.git.remote(folder);
  if (remote) throw new Conflict(`the project folder is already a git repository linked to ${remote}; remove that remote or publish from another folder`);
}

export async function publish(deps: GitHubDeps, projectId: string, request: PublishRequest): Promise<GitHubStatusResponse> {
  return deps.locks.with(projectId, "github", async () => {
    await requireAccount(deps);
    const { project } = await regenerate(deps, projectId);
    const folder = project.folder;
    await ensureUnlinked(deps, folder);
    await deps.scaffold.ensureFile(folder, GITIGNORE_FILE, GITIGNORE);
    await deps.scaffold.ensureFile(folder, README_FILE, readme(project.name));
    await deps.uow.run(async () => {
      if (!(await deps.git.isRepo(folder))) await deps.git.init(folder, DEFAULT_BRANCH);
      const scoped = (await deps.git.changes(folder)).filter((c) => inPublishedScope(c.path)).map((c) => c.path);
      await deps.git.stage(folder, scoped);
      await deps.git.commit(folder, FIRST_COMMIT);
    });
    const created = await deps.host.createRepo({ owner: request.owner, name: request.name, visibility: request.visibility, description: request.description ?? "" });
    await deps.git.setRemote(folder, created.cloneUrl);
    const link: RepoLink = {
      owner: created.owner,
      name: created.name,
      url: created.url,
      visibility: created.visibility,
      branch: DEFAULT_BRANCH,
      lastPull: null,
      lastPush: null,
      fetchedAt: null,
    };
    await deps.git.writeLink(folder, link);
    try {
      await deps.git.push(folder, link.branch);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new Unavailable(`the repository was created at ${created.url}, but ${reason}. Check your access and use "Push changes" to retry`);
    }
    await deps.git.writeLink(folder, { ...link, lastPush: now() });
    return statusOf(deps, await readProject(deps, projectId), false);
  });
}
