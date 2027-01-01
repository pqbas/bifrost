import type { Diagram, ExternalServiceId, ServiceKeysResponse } from "@bifrost/shared";
import { newDiagramIfMissing } from "../../../shared/diagram.js";
import type { UnitOfWork } from "../../../shared/uow.js";
import { checkRef, externalServices, keyRefOf, staleAfter, type ServiceKeyStore } from "../domain/model.js";

type Blocks = Pick<Diagram, "nodes">;

export async function savedKeyIds(store: ServiceKeyStore, projectId: string, diagram: Blocks): Promise<Set<string>> {
  const nodes = externalServices(diagram);
  const saved = await Promise.all(nodes.map((n) => store.has(keyRefOf(projectId, n))));
  return new Set(nodes.filter((_, i) => saved[i]).map((n) => n.id));
}

export async function keyStatus(uow: UnitOfWork, store: ServiceKeyStore, projectId: string): Promise<ServiceKeysResponse> {
  const diagram = await uow.run(async (tx) => {
    await tx.projects.get(projectId);
    return tx.diagrams.get(projectId).catch(newDiagramIfMissing);
  });
  const saved = await savedKeyIds(store, projectId, diagram);
  return { keys: externalServices(diagram).map((n) => ({ nodeId: n.id, saved: saved.has(n.id) })) };
}

export async function saveKey(uow: UnitOfWork, store: ServiceKeyStore, projectId: string, nodeId: string, key: { service: ExternalServiceId; value: string }): Promise<void> {
  const ref = checkRef({ projectId, nodeId, service: key.service });
  await uow.run(async (tx) => {
    await tx.projects.get(projectId);
    await store.write(ref, key.value);
  });
}

export async function removeKey(uow: UnitOfWork, store: ServiceKeyStore, projectId: string, nodeId: string): Promise<void> {
  await uow.run(async (tx) => tx.projects.get(projectId));
  await store.prune(projectId, (key) => key.nodeId === nodeId);
}

export async function dropReplacedKeys(store: ServiceKeyStore, projectId: string, before: Blocks, after: Blocks): Promise<void> {
  const stale = staleAfter(before, after);
  if (!stale) return;
  await store.prune(projectId, stale).catch((err: unknown) => console.error("keys of removed or changed blocks were not removed:", err instanceof Error ? err.message : err));
}
