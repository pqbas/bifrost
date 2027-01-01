import { newDiagramIfMissing, type Diagram } from "#server/shared/diagram.js";
import type { UnitOfWork } from "#server/shared/uow.js";
import type { TerraformProject } from "#server/features/terraform/domain/model.js";
import { missingKeyWarnings, type ServiceKeyStore } from "#server/features/service-keys/domain/model.js";
import { savedKeyIds } from "#server/features/service-keys/services/keys.js";
import { previewTerraform } from "./regenerate.js";

async function withKeyWarnings(project: TerraformProject, projectId: string, diagram: Diagram, keys: ServiceKeyStore | undefined): Promise<TerraformProject> {
  if (!keys) return project;
  const missing = missingKeyWarnings(diagram, await savedKeyIds(keys, projectId, diagram));
  return missing.length ? { ...project, warnings: [...missing, ...project.warnings] } : project;
}

export async function terraformForDiagram(uow: UnitOfWork, projectId: string, diagram: Diagram, keys?: ServiceKeyStore): Promise<TerraformProject> {
  const project = await uow.run(async (tx) => previewTerraform(tx, projectId, (await tx.projects.get(projectId)).name, diagram));
  return withKeyWarnings(project, projectId, diagram, keys);
}

export async function terraformForSavedDiagram(uow: UnitOfWork, projectId: string, keys?: ServiceKeyStore): Promise<TerraformProject> {
  const { project, diagram } = await uow.run(async (tx) => {
    const saved = await tx.projects.get(projectId);
    const diagram = await tx.diagrams.get(projectId).catch(newDiagramIfMissing);
    return { project: await previewTerraform(tx, projectId, saved.name, diagram), diagram };
  });
  return withKeyWarnings(project, projectId, diagram, keys);
}
