import { join } from "node:path";
import { defaultServerLog, type ServerLog } from "../../../log/server-log.js";
import { readFailure } from "../../../storage/json-file.js";
import type { DeployTarget } from "../../handoff/domain/model.js";
import type { DeployTargets } from "../../handoff/domain/ports.js";
import type { DeployWorkspace } from "../domain/ports.js";
import { deployTargetOf } from "../domain/rules.js";
import { DEPLOY_DIR, DEPLOYMENT_FILE, SETTINGS_FILE } from "./workspace.js";

export class WorkspaceDeployTargets implements DeployTargets {
  constructor(
    private readonly workspace: DeployWorkspace,
    private readonly log: ServerLog = defaultServerLog,
  ) {}

  async of(projectFolder: string): Promise<DeployTarget> {
    const without = (name: string) => (err: unknown): null => {
      this.log.warn("deploy", `${join(projectFolder, DEPLOY_DIR, name)}: ${readFailure(err)}`);
      return null;
    };
    const [deployment, settings] = await Promise.all([
      this.workspace.readDeployment(projectFolder).catch(without(DEPLOYMENT_FILE)),
      this.workspace.readSettings(projectFolder).catch(without(SETTINGS_FILE)),
    ]);
    return deployTargetOf(deployment, settings);
  }
}
