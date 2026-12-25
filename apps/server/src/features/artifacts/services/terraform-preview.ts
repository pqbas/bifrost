import { newDiagramIfMissing, type Diagram } from "../../../shared/diagram.js";
import type { UnitOfWork } from "../../../shared/uow.js";
import type { TerraformProject } from "../../terraform/domain/model.js";
import { previewTerraform } from "./regenerate.js";

export async function terraformForDiagram(uow: UnitOfWork, projectId: string, diagram: Diagram): Promise<TerraformProject> {
  return uow.run(async (tx) => previewTerraform(tx, projectId, (await tx.projects.get(projectId)).name, diagram));
}

export async function terraformForSavedDiagram(uow: UnitOfWork, projectId: string): Promise<TerraformProject> {
  return uow.run(async (tx) => {
    const project = await tx.projects.get(projectId);
    const diagram = await tx.diagrams.get(projectId).catch(newDiagramIfMissing);
    return previewTerraform(tx, projectId, project.name, diagram);
  });
}
