import type { DiagramRepository } from "../features/diagram/domain/model.js";
import type { ProjectRepository } from "../features/projects/domain.js";
import type { HandoffStore } from "../features/handoff/domain/ports.js";
import type { TerraformFileStore } from "../features/terraform/domain/ports.js";

export interface Repositories {
  projects: ProjectRepository;
  diagrams: DiagramRepository;
  terraformFiles: TerraformFileStore;
  handoff: HandoffStore;
}

export interface UnitOfWork {
  run<T>(work: (tx: Repositories) => Promise<T>): Promise<T>;
}
