import { join } from "node:path";
import { projectSlug, type HandoffResponse } from "@bifrost/shared";
import { zipStoredBytes } from "@bifrost/shared";
import { NotFound } from "../../../shared/errors.js";
import type { UnitOfWork } from "../../../shared/uow.js";
import { newDiagramIfMissing } from "../../../shared/diagram.js";
import { isCodeSlug } from "../domain/model.js";
import type { FolderOpener, HandoffFiles } from "../domain/ports.js";
import { syncHandoff, type SyncedHandoff } from "./sync-handoff.js";

interface Synced extends SyncedHandoff {
  projectName: string;
}

function synced(uow: UnitOfWork, projectId: string): Promise<Synced> {
  return uow.run(async (tx) => {
    const project = await tx.projects.get(projectId);
    const diagram = await tx.diagrams.get(projectId).catch(newDiagramIfMissing);
    return { ...(await syncHandoff(tx, projectId, project.name, diagram)), projectName: project.name };
  });
}

function toResponse({ plan, snapshot }: SyncedHandoff): HandoffResponse {
  return {
    projectFolder: snapshot.projectFolder,
    codeFolder: snapshot.codeFolder,
    projectDoc: plan.view.projectDoc,
    blocks: plan.view.blocks.map((b) => ({ ...b, folder: join(snapshot.codeFolder, b.slug), relativeFolder: `code/${b.slug}` })),
    orphans: plan.view.orphans.map((slug) => ({ slug, folder: join(snapshot.codeFolder, slug) })),
  };
}

export async function getHandoff(uow: UnitOfWork, projectId: string): Promise<HandoffResponse> {
  return toResponse(await synced(uow, projectId));
}

export interface HandoffZip {
  filename: string;
  bytes: Uint8Array;
}

export async function handoffZip(uow: UnitOfWork, files: HandoffFiles, projectId: string): Promise<HandoffZip> {
  const sync = await synced(uow, projectId);
  const slug = projectSlug(sync.projectName);
  const encoder = new TextEncoder();
  const entries = (await files.bundle(sync.snapshot.projectFolder)).map((f) => ({ name: encoder.encode(`${slug}-entrega/${f.path}`), data: f.data }));
  return { filename: `${slug}-entrega.zip`, bytes: zipStoredBytes(entries) };
}

export async function openBlockFolder(uow: UnitOfWork, opener: FolderOpener, projectId: string, nodeId: string): Promise<string> {
  const response = toResponse(await synced(uow, projectId));
  const block = response.blocks.find((b) => b.nodeId === nodeId);
  if (!block || !isCodeSlug(block.slug)) throw new NotFound(`handoff folder of block ${nodeId}`);
  await opener.open(block.folder, response.codeFolder);
  return block.folder;
}
