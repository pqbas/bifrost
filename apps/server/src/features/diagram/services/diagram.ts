import type { DiagramChange } from "@bifrost/shared";
import { Conflict } from "#server/shared/errors.js";
import type { Repositories, UnitOfWork } from "#server/shared/uow.js";
import { regenerateArtifacts } from "#server/features/artifacts/services/regenerate.js";
import type { ServiceKeyStore } from "#server/features/service-keys/domain/model.js";
import { dropReplacedKeys } from "#server/features/service-keys/services/keys.js";
import { applyChanges, type AppliedChanges } from "../domain/changes.js";
import { newDiagramIfMissing, type Diagram } from "#server/shared/diagram.js";
import { NO_FEED, nextRevision, type DiagramFeed } from "../domain/model.js";

export interface SaveOptions {
  baseRevision?: string | null;
  writer?: string | null;
  feed?: DiagramFeed;
  keys?: ServiceKeyStore | undefined;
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

async function settle(options: SaveOptions, projectId: string, before: Diagram, diagram: Diagram): Promise<void> {
  if (options.keys) await dropReplacedKeys(options.keys, projectId, before, diagram);
  (options.feed ?? NO_FEED).publish({ projectId, diagram, writer: options.writer ?? null });
}

export async function saveDiagram(uow: UnitOfWork, projectId: string, diagram: Diagram, now: () => Date = () => new Date(), options: SaveOptions = {}): Promise<Diagram> {
  const { before, saved } = await uow.run(async (tx) => {
    await tx.projects.get(projectId);
    const current = await tx.diagrams.get(projectId).catch(newDiagramIfMissing);
    if (options.baseRevision && current.updatedAt && current.updatedAt !== options.baseRevision)
      throw new Conflict(`the diagram changed on the server (revision ${current.updatedAt}, yours ${options.baseRevision})`);
    return { before: current, saved: await store(tx, projectId, current, diagram, now()) };
  });
  await settle(options, projectId, before, saved);
  return saved;
}

export async function changeDiagram(
  uow: UnitOfWork,
  projectId: string,
  changes: readonly DiagramChange[],
  options: SaveOptions & { newId?: () => string; now?: () => Date } = {},
): Promise<AppliedChanges> {
  const { before, applied } = await uow.run(async (tx) => {
    await tx.projects.get(projectId);
    const current = await tx.diagrams.get(projectId).catch(newDiagramIfMissing);
    const { diagram, results } = applyChanges(current, changes, options.newId);
    return { before: current, applied: { diagram: await store(tx, projectId, current, diagram, (options.now ?? (() => new Date()))()), results } };
  });
  await settle(options, projectId, before, applied.diagram);
  return applied;
}
