import { createHash } from "node:crypto";
import { CODE_DIR, HANDOFF_FILE, handoffModeOf, type Diagram } from "@bifrost/shared";
import type { CodeLayout, NamedNode, Topology } from "../../terraform/domain/model.js";
import { nameNodes } from "../../terraform/domain/names.js";
import { classifyEdges } from "../../terraform/domain/wiring.js";
import { placeOf } from "./context.js";
import { blockDoc, blockSummary, orphanDoc } from "./docs.js";
import { assignSlugs } from "./layout.js";
import { emptyManifest, MANIFEST_VERSION, type BlockView, type CodeManifest, type CodeSnapshot, type FileWrite, type FolderFiles, type HandoffView, type HandoffWrite, type ManifestEntry, type Starter } from "./model.js";
import { projectDoc } from "./project-doc.js";
import { starterFor } from "./starters.js";
import { serverBlock } from "../../../blocks/registry.js";

export const contentHash = (content: string | Uint8Array): string => createHash("sha256").update(content).digest("hex");

export interface HandoffPlan {
  layout: CodeLayout;
  write: HandoffWrite;
  view: HandoffView;
}

interface Reconciled {
  writes: FileWrite[];
  deletes: string[];
  record: Record<string, string>;
  files: FolderFiles;
}

export function reconcileStarter(starter: Starter, current: FolderFiles | undefined, recorded: Record<string, string>): Reconciled {
  const desired = new Map(starter.files.map((f) => [f.path, f.content]));
  const writes: FileWrite[] = [];
  const deletes: string[] = [];
  const record: Record<string, string> = {};
  const files: FolderFiles = { ...(current ?? {}) };
  const write = (path: string, content: string, hash: string): void => {
    writes.push({ path, content });
    files[path] = hash;
    record[path] = hash;
  };
  for (const [path, content] of desired) {
    const hash = contentHash(content);
    const now = current?.[path];
    if (!current) write(path, content, hash);
    else if (path in recorded) {
      if (now === undefined) continue;
      if (now === recorded[path]) {
        if (now === hash) record[path] = hash;
        else write(path, content, hash);
      } else record[path] = recorded[path] ?? "";
    } else if (now === undefined) write(path, content, hash);
    else if (now === hash) record[path] = hash;
  }
  for (const [path, hash] of Object.entries(recorded)) {
    if (desired.has(path) || current?.[path] !== hash) continue;
    deletes.push(path);
    delete files[path];
  }
  return { writes, deletes, record, files };
}

const inFolder = (slug: string, path: string): string => `${CODE_DIR}/${slug}/${path}`;

function isPlaceholder(n: NamedNode, starter: Starter, result: Reconciled): boolean {
  const own = serverBlock(n.kind).handoff.placeholder;
  if (own) return own(n);
  const entry = starter.entry;
  return !!entry && result.files[entry] !== undefined && result.files[entry] === result.record[entry];
}

function untouchedOrphan(files: FolderFiles, entry: ManifestEntry | undefined): boolean {
  return Object.entries(files).every(([path, hash]) => path === HANDOFF_FILE || entry?.starter[path] === hash);
}

export interface PlanInput {
  diagram: Diagram;
  projectName: string;
  snapshot: CodeSnapshot;
}

export function planHandoff({ diagram, projectName, snapshot }: PlanInput): HandoffPlan {
  const manifest: CodeManifest = snapshot.manifest.version === MANIFEST_VERSION ? snapshot.manifest : emptyManifest();
  const named = nameNodes(diagram.nodes);
  const { connections } = classifyEdges(named, diagram.edges);
  const slugs = assignSlugs(named, manifest, Object.keys(snapshot.folders));
  const preliminary: CodeLayout = new Map([...slugs].map(([id, slug]) => [id, { slug, files: Object.keys(snapshot.folders[slug] ?? {}) }]));
  const t: Topology = { connections, code: preliminary };
  const place = placeOf(projectName, snapshot.target);
  const writes: FileWrite[] = [];
  const deletes: string[] = [];
  const blocks: Record<string, ManifestEntry> = { ...manifest.blocks };
  const layout = new Map<string, { slug: string; files: string[] }>();
  const views: BlockView[] = [];

  for (const n of named) {
    const mode = handoffModeOf(n.kind);
    const slug = slugs.get(n.node.id);
    if (!mode || !slug) continue;
    const known = manifest.blocks[n.node.id];
    const recorded = known && known.slug === slug ? known.starter : {};
    const starter = starterFor(t, n, place);
    const current = snapshot.folders[slug];
    const result = reconcileStarter(starter, current, recorded);
    writes.push(...result.writes.map((w) => ({ path: inFolder(slug, w.path), content: w.content })));
    deletes.push(...result.deletes.map((d) => inFolder(slug, d)));
    blocks[n.node.id] = { slug, kind: n.kind, starter: result.record };
    const placeholder = mode === "code" && isPlaceholder(n, starter, result);
    const doc = blockDoc({ t, n, place, slug, placeholder, entry: starter.entry });
    writes.push({ path: inFolder(slug, HANDOFF_FILE), content: doc });
    const files = [...new Set([...Object.keys(result.files), HANDOFF_FILE])].sort();
    layout.set(n.node.id, { slug, files });
    views.push({ nodeId: n.node.id, kind: n.kind, label: n.label, mode, slug, entryFile: starter.entry, placeholder, files, summary: blockSummary(t, n), doc });
  }

  const used = new Set(slugs.values());
  const orphans: string[] = [];
  for (const [slug, files] of Object.entries(snapshot.folders)) {
    if (used.has(slug)) continue;
    const owner = Object.entries(blocks).find(([, e]) => e.slug === slug);
    if (untouchedOrphan(files, owner?.[1])) {
      deletes.push(...[...Object.keys(files), HANDOFF_FILE].map((p) => inFolder(slug, p)));
      if (owner) delete blocks[owner[0]];
      continue;
    }
    orphans.push(slug);
    writes.push({ path: inFolder(slug, HANDOFF_FILE), content: orphanDoc(slug) });
  }

  const final: Topology = { connections, code: layout };
  const doc = projectDoc({ projectName, t: final, nodes: named, blocks: views, place, orphans });
  writes.push({ path: HANDOFF_FILE, content: doc });
  return {
    layout,
    write: { writes, deletes, manifest: { version: MANIFEST_VERSION, blocks } },
    view: { projectDoc: doc, blocks: views, orphans },
  };
}
