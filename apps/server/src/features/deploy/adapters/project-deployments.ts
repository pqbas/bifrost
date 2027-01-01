import { cloudsOfResources, type Diagram, type ProjectStack, type ProjectSync } from "@bifrost/shared";
import { NO_DEPLOYMENTS, NOT_DEPLOYED, type DeployedFootprint, type LastRun, type Project, type ProjectDeployments } from "#server/features/projects/domain.js";
import { TerraformTrackedState } from "../check/adapters/terraform-state.js";
import type { RecordedState } from "../check/domain/ports.js";
import { CLOUD_RULES } from "../domain/clouds.js";
import type { DeployWorkspace } from "../domain/ports.js";
import { recordedResources } from "../services/recorded-resources.js";

export type DeployAnswers = Pick<ProjectDeployments, "lastRun" | "sync" | "stack" | "withoutChecks">;

export class DeployStateFootprints implements ProjectDeployments {
  constructor(
    private readonly workspace: DeployWorkspace,
    private readonly busy: (projectId: string) => boolean,
    private readonly answers: DeployAnswers = NO_DEPLOYMENTS,
    private readonly state: RecordedState = new TerraformTrackedState(),
  ) {}

  async footprint({ folder }: Project): Promise<DeployedFootprint> {
    const deploymentRead = this.workspace.readDeployment(folder);
    const [deployment, settings, resources] = await Promise.all([
      deploymentRead,
      this.workspace.readSettings(folder),
      recordedResources(this.state, folder, deploymentRead),
    ]);
    if (resources.length === 0) return NOT_DEPLOYED;
    return {
      resources: resources.length,
      account: deployment?.account || null,
      region: null,
      gcp: null,
      ...Object.assign({}, ...cloudsOfResources(resources).map((cloud) => CLOUD_RULES[cloud].footprint(deployment, settings))),
    };
  }

  lastRun(project: Project): Promise<LastRun | null> {
    return this.answers.lastRun(project);
  }

  isBusy(projectId: string): boolean {
    return this.busy(projectId);
  }

  sync(project: Project, diagram: Diagram): Promise<ProjectSync> {
    return this.answers.sync(project, diagram);
  }

  stack(project: Project, diagram: Diagram): Promise<ProjectStack> {
    return this.answers.stack(project, diagram);
  }

  withoutChecks<T>(projectId: string, work: () => Promise<T>): Promise<T> {
    return this.answers.withoutChecks(projectId, work);
  }
}
