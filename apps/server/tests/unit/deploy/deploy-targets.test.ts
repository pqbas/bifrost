import { expect, test } from "bun:test";
import { WorkspaceDeployTargets } from "../../../src/features/deploy/adapters/deploy-targets.js";
import { FileDeployWorkspace } from "../../../src/features/deploy/adapters/workspace.js";
import { deployTargetOf } from "../../../src/features/deploy/domain/rules.js";
import { captureLog } from "../../captured-log.js";

class RejectingWorkspace extends FileDeployWorkspace {
  override async readDeployment(): Promise<never> {
    throw Object.assign(new Error("secret detail"), { code: "EACCES" });
  }

  override async readSettings(): Promise<never> {
    throw new Error("secret detail");
  }
}

test("a workspace that rejects leaves one warn per file and the target falls back", async () => {
  const { log, entries, firstLines } = captureLog();
  const target = await new WorkspaceDeployTargets(new RejectingWorkspace(log), log).of("/projects/Shop");
  expect(target).toEqual(deployTargetOf(null, null));
  expect(firstLines().sort()).toEqual([
    "warn [deploy] /projects/Shop/deploy/deployment.json: cannot be read (EACCES)",
    "warn [deploy] /projects/Shop/deploy/settings.json: cannot be read (unknown error)",
  ]);
  expect(entries).toHaveLength(2);
});
