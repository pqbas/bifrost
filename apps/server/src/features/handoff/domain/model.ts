import type { BlockKind, HandoffMode } from "@bifrost/shared";

export const MANIFEST_FILE = ".bifrost-code.json";
export const MANIFEST_VERSION = 1;

const CODE_SLUG = /^[a-z0-9][a-z0-9-]{0,127}$/;

export const isCodeSlug = (slug: string): boolean => CODE_SLUG.test(slug);

export interface ManifestEntry {
  slug: string;
  kind: BlockKind;
  starter: Record<string, string>;
}

export interface CodeManifest {
  version: typeof MANIFEST_VERSION;
  blocks: Record<string, ManifestEntry>;
}

export const emptyManifest = (): CodeManifest => ({ version: MANIFEST_VERSION, blocks: {} });

export type FolderFiles = Record<string, string>;

export interface DeployTarget {
  region: string | null;
  account: string | null;
  /** Google Cloud region. The project id is never written in the documents, because they can be published. */
  gcpRegion?: string | null;
}

export interface CodeSnapshot {
  projectFolder: string;
  codeFolder: string;
  manifest: CodeManifest;
  folders: Record<string, FolderFiles>;
  target: DeployTarget;
}

export interface StarterFile {
  path: string;
  content: string;
}

export interface Starter {
  entry: string | null;
  files: StarterFile[];
}

export interface FileWrite {
  path: string;
  content: string;
}

export interface HandoffWrite {
  writes: FileWrite[];
  deletes: string[];
  manifest: CodeManifest;
}

export interface BlockView {
  nodeId: string;
  kind: BlockKind;
  label: string;
  mode: HandoffMode;
  slug: string;
  entryFile: string | null;
  placeholder: boolean;
  files: string[];
  summary: string;
  doc: string;
}

export interface HandoffView {
  projectDoc: string;
  blocks: BlockView[];
  orphans: string[];
}
