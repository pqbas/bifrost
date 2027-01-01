import { codeSlug, handoffModeOf } from "@bifrost/shared";
import type { NamedNode } from "#server/features/terraform/domain/model.js";
import { isCodeSlug, type CodeManifest } from "./model.js";

export function assignSlugs(nodes: readonly NamedNode[], manifest: CodeManifest, existingFolders: readonly string[]): Map<string, string> {
  const slugs = new Map<string, string>();
  const taken = new Set<string>(existingFolders);
  for (const entry of Object.values(manifest.blocks)) taken.add(entry.slug);
  const handed = nodes.filter((n) => handoffModeOf(n.kind));
  for (const n of handed) {
    const known = manifest.blocks[n.node.id];
    if (known && known.kind === n.kind && isCodeSlug(known.slug)) slugs.set(n.node.id, known.slug);
  }
  for (const n of handed) {
    if (slugs.has(n.node.id)) continue;
    const base = codeSlug(n.tfName);
    let slug = base;
    for (let i = 2; taken.has(slug); i++) slug = `${base}-${i}`;
    taken.add(slug);
    slugs.set(n.node.id, slug);
  }
  return slugs;
}
