import { serverBlock } from "#server/blocks/registry.js";
import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { code, folderOf, GENERATED_NOTE, sections, title, type DocInput } from "./doc-kit.js";

export { connectionEffect, type DocInput } from "./doc-kit.js";

export function blockDoc(input: DocInput): string {
  return serverBlock(input.n.kind).handoff.doc(input) ?? sections(`# ${title(input.n)}`, GENERATED_NOTE);
}

export const blockSummary = (t: Topology, n: NamedNode): string => serverBlock(n.kind).handoff.summary(t, n) ?? "";

export function orphanDoc(slug: string): string {
  return sections(
    `# Folder ${code(folderOf(slug))} without a block`,
    "> Bifrost generates this document.",
    "The block for this folder is no longer in the diagram. Bifrost never deletes anyone's code, so the folder stays here and is no longer deployed. Delete it by hand when you no longer need it.",
  );
}
