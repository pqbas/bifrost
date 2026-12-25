import type { DiagramChange } from "@bifrost/shared";
import { Conflict } from "../../../shared/errors.js";
import type { Repositories, UnitOfWork } from "../../../shared/uow.js";
import { regenerateArtifacts } from "../../artifacts/services/regenerate.js";
import { applyChanges, type AppliedChanges } from "../domain/changes.js";
import { newDiagramIfMissing, type Diagram } from "../../../shared/diagram.js";
import { NO_FEED, nextRevision, type DiagramFeed } from "../domain/model.js";

export interface SaveOptions {
  baseRevision?: string | null;
  writer?: string | null;
  feed?: DiagramFeed;
}

export async function getDiagram(uow: UnitOfWork, projectId: string): Promise<Diagram> {
  return uow.run(async (tx) => {
    await tx.projects.get(projectId);
    return tx.diagrams.get(projectId).catch(newDiagramIfMissing);
  });
}

async function store(tx: Repositories, projectId: string, current: Diagram, next: Diagram, now: Date): Promise<Diagram> {
  const project = await tx.projects.get(projectId);
  const saved: Diagram = { ...next, updatedAt: nextRevision(current.updatedAt, now) };
  await tx.diagrams.update(projectId, saved);
  await regenerateArtifacts(tx, projectId, project.name, saved);
  return saved;
}

function announce(options: SaveOptions, projectId: string, diagram: Diagram): void {
  (options.feed ?? NO_FEED).publish({ projectId, diagram, writer: options.writer ?? null });
}

export async function saveDiagram(uow: UnitOfWork, projectId: string, diagram: Diagram, now: () => Date = () => new Date(), options: SaveOptions = {}): Promise<Diagram> {
  const saved = await uow.run(async (tx) => {
    await tx.projects.get(projectId);
    const current = await tx.diagrams.get(projectId).catch(newDiagramIfMissing);
    if (options.baseRevision && current.updatedAt && current.updatedAt !== options.baseRevision)
      throw new Conflict(`the diagram changed on the server (revision ${current.updatedAt}, yours ${options.baseRevision})`);
    return store(tx, projectId, current, diagram, now());
  });
  announce(options, projectId, saved);
  return saved;
}

export async function changeDiagram(
  uow: UnitOfWork,
  projectId: string,
  changes: readonly DiagramChange[],
  options: SaveOptions & { newId?: () => string; now?: () => Date } = {},
): Promise<AppliedChanges> {
  const applied = await uow.run(async (tx) => {
    await tx.projects.get(projectId);
    const current = await tx.diagrams.get(projectId).catch(newDiagramIfMissing);
    const { diagram, results } = applyChanges(current, changes, options.newId);
    return { diagram: await store(tx, projectId, current, diagram, (options.now ?? (() => new Date()))()), results };
  });
  announce(options, projectId, applied.diagram);
  return applied;
}
