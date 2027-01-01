import { BLOCK_DEFINITIONS, BLOCK_KINDS, type BlockKind } from "./blocks.js";
import type { HandoffMode } from "./blocks/kind.js";

export const CODE_DIR = "code";
export const HANDOFF_FILE = "HANDOFF.md";
export const SAMPLE_EVENT_FILE = "event.json";

export type { HandoffMode } from "./blocks/kind.js";

export const HANDOFF_MODES: Partial<Record<BlockKind, HandoffMode>> = Object.fromEntries(
  BLOCK_KINDS.flatMap((kind) => {
    const mode = BLOCK_DEFINITIONS[kind].handoff;
    return mode ? [[kind, mode]] : [];
  }),
);

export const handoffModeOf = (kind: BlockKind): HandoffMode | null => HANDOFF_MODES[kind] ?? null;

export interface HandoffBlock {
  nodeId: string;
  kind: BlockKind;
  label: string;
  mode: HandoffMode;
  slug: string;
  folder: string;
  relativeFolder: string;
  entryFile: string | null;
  placeholder: boolean;
  files: string[];
  summary: string;
  doc: string;
}

export interface HandoffOrphan {
  slug: string;
  folder: string;
}

export interface HandoffResponse {
  projectFolder: string;
  codeFolder: string;
  projectDoc: string;
  blocks: HandoffBlock[];
  orphans: HandoffOrphan[];
}

export interface OpenFolderResponse {
  opened: string;
}

export const codeSlug = (identifier: string): string => identifier.replace(/_/g, "-");

export const ZIP_EXCLUDES = [HANDOFF_FILE, SAMPLE_EVENT_FILE] as const;

