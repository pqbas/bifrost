import type { DeployTarget } from "../../handoff/domain/model.js";
import type { DeployTargets } from "../../handoff/domain/ports.js";
import type { DeployWorkspace } from "../domain/ports.js";
import { deployTargetOf } from "../domain/rules.js";

export class WorkspaceDeployTargets implements DeployTargets {
  constructor(private readonly workspace: DeployWorkspace) {}

  async of(projectFolder: string): Promise<DeployTarget> {
    const deployment = await this.workspace.readDeployment(projectFolder).catch(() => null);
    const settings = deployment ? null : await this.workspace.readSettings(projectFolder).catch(() => null);
    return deployTargetOf(deployment, settings);
  }
}
