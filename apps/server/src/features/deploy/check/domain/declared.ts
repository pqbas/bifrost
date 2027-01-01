import type { Diagram, TerraformFile } from "@bifrost/shared";
import { indexAddresses, ownerOf, type AddressIndex } from "#server/features/deploy/domain/addresses.js";
import type { DeclaredResource } from "./model.js";
import { scanResources } from "./scan.js";

export const declaredIn = (files: readonly Pick<TerraformFile, "content">[], index: AddressIndex): DeclaredResource[] =>
  scanResources(files).map(({ address, type, sets }) => ({ address, type, nodeIds: ownerOf(index, address).nodeIds, sets }));

export function declaredResources(files: TerraformFile[], diagram: Pick<Diagram, "nodes" | "edges">): DeclaredResource[] {
  const index = indexAddresses(files);
  const declared = declaredIn(files, index);
  const owners = new Set(declared.flatMap((r) => r.nodeIds));
  const without = new Set(diagram.nodes.map((n) => n.id).filter((id) => !owners.has(id)));
  const borrowers = new Map(diagram.edges.map((e) => [e.id, [e.source, e.target].filter((id) => without.has(id))]));
  return declared.map((r) => {
    const borrowed = ownerOf(index, r.address).edgeIds.flatMap((id) => borrowers.get(id) ?? []);
    return { ...r, nodeIds: [...new Set([...r.nodeIds, ...borrowed])] };
  });
}
