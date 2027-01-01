import type { Diagram } from "@bifrost/shared";
import type { Repositories } from "../../../shared/uow.js";
import type { CodeSnapshot } from "../domain/model.js";
import { planHandoff, type HandoffPlan } from "../domain/sync.js";

export interface SyncedHandoff {
  plan: HandoffPlan;
  snapshot: CodeSnapshot;
}

export async function syncHandoff(tx: Repositories, projectId: string, projectName: string, diagram: Diagram): Promise<SyncedHandoff> {
  const snapshot = await tx.handoff.snapshot(projectId);
  const plan = planHandoff({ diagram, projectName, snapshot });
  await tx.handoff.write(projectId, plan.write);
  return { plan, snapshot };
}
