import type { Project, ProjectRepos, RepoRef } from "#server/features/projects/domain.js";
import type { GitRepo } from "../domain/ports.js";

export class LinkedRepos implements ProjectRepos {
  constructor(private readonly git: GitRepo) {}

  async repo(project: Project): Promise<RepoRef | null> {
    const link = await this.git.readLink(project.folder);
    return link ? { owner: link.owner, name: link.name, url: link.url } : null;
  }
}
