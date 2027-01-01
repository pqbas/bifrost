import type { Diagram } from "#server/shared/diagram.js";
import type { Repositories } from "#server/shared/uow.js";
import { planHandoff } from "#server/features/handoff/domain/sync.js";
import { syncHandoff, type SyncedHandoff } from "#server/features/handoff/services/sync-handoff.js";
import { generateTerraform } from "#server/features/terraform/domain/generate.js";
import type { TerraformProject } from "#server/features/terraform/domain/model.js";

export interface Artifacts {
  terraform: TerraformProject;
  handoff: SyncedHandoff;
}

export async function regenerateArtifacts(tx: Repositories, projectId: string, projectName: string, diagram: Diagram): Promise<Artifacts> {
  const handoff = await syncHandoff(tx, projectId, projectName, diagram);
  const terraform = generateTerraform(diagram, { projectName, code: handoff.plan.layout });
  await tx.terraformFiles.write(projectId, terraform.files);
  return { terraform, handoff };
}

export async function previewTerraform(tx: Repositories, projectId: string, projectName: string, diagram: Diagram): Promise<TerraformProject> {
  const { layout } = planHandoff({ diagram, projectName, snapshot: await tx.handoff.snapshot(projectId) });
  return generateTerraform(diagram, { projectName, code: layout });
}
