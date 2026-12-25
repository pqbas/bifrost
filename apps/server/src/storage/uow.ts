import { FileDiagramRepository } from "../features/diagram/adapters/file-repository.js";
import { FileProjectRepository } from "../features/projects/repository.js";
import { FileHandoffStore } from "../features/handoff/adapters/file-store.js";
import { NO_DEPLOY_TARGETS, type DeployTargets } from "../features/handoff/domain/ports.js";
import { FileTerraformFileStore } from "../features/terraform/adapters/file-store.js";
import type { Repositories, UnitOfWork } from "../shared/uow.js";
import { ProjectFolders } from "./project-folders.js";

export interface FileAdapters {
  deployTargets?: DeployTargets;
}

export class FileUnitOfWork implements UnitOfWork {
  private readonly folders: ProjectFolders;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly deployTargets: DeployTargets;

  constructor(projectsRoot: string, adapters: FileAdapters = {}) {
    this.folders = new ProjectFolders(projectsRoot);
    this.deployTargets = adapters.deployTargets ?? NO_DEPLOY_TARGETS;
  }

  run<T>(work: (tx: Repositories) => Promise<T>): Promise<T> {
    const next = this.queue.then(() => this.transaction(work));
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async transaction<T>(work: (tx: Repositories) => Promise<T>): Promise<T> {
    const projects = new FileProjectRepository(this.folders);
    const locate = (id: string) => projects.folderOf(id);
    const diagrams = new FileDiagramRepository(locate);
    const terraformFiles = new FileTerraformFileStore(locate);
    const handoff = new FileHandoffStore(locate, this.deployTargets);
    let result: T;
    try {
      result = await work({ projects, diagrams, terraformFiles, handoff });
    } catch (err) {
      diagrams.rollback();
      terraformFiles.rollback();
      handoff.rollback();
      await projects.rollback();
      throw err;
    }
    await diagrams.commit();
    await terraformFiles.commit();
    await handoff.commit();
    await projects.commit();
    return result;
  }
}
