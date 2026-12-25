import { join } from "node:path";
import type { DeployedFootprint, LastRun, Project, ProjectDeployments } from "../../projects/domain.js";
import type { DeployWorkspace } from "../domain/ports.js";
import { DEPLOY_DIR, STATE_FILE } from "./workspace.js";

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function countStateResources(state: unknown): number {
  if (!isRecord(state) || !Array.isArray(state.resources)) return 0;
  return state.resources
    .filter((r): r is Record<string, unknown> => isRecord(r) && r.mode === "managed")
    .reduce((sum, r) => sum + (Array.isArray(r.instances) ? r.instances.length : 1), 0);
}

export class DeployStateFootprints implements ProjectDeployments {
  constructor(
    private readonly workspace: DeployWorkspace,
    private readonly busy: (projectId: string) => boolean,
  ) {}

  async footprint(project: Project): Promise<DeployedFootprint> {
    const [deployment, settings, inState] = await Promise.all([
      this.workspace.readDeployment(project.folder),
      this.workspace.readSettings(project.folder),
      this.stateResources(project.folder),
    ]);
    const resources = Math.max(deployment?.resources.length ?? 0, inState);
    if (resources === 0) return { resources: 0, account: null, region: null };
    return {
      resources,
      account: deployment?.account || null,
      region: deployment?.region || settings?.region || null,
    };
  }

  async lastRun(project: Project): Promise<LastRun | null> {
    const run = await this.workspace.latestRun(project.folder);
    return run ? { kind: run.kind, status: run.status, at: run.finishedAt ?? run.updatedAt } : null;
  }

  isBusy(projectId: string): boolean {
    return this.busy(projectId);
  }

  private async stateResources(folder: string): Promise<number> {
    const file = Bun.file(join(folder, DEPLOY_DIR, STATE_FILE));
    if (!(await file.exists())) return 0;
    return countStateResources(await file.json().catch(() => null));
  }
}
