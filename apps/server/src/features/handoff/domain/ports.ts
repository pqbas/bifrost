import type { CodeSnapshot, DeployTarget, HandoffWrite } from "./model.js";

export interface HandoffStore {
  snapshot(projectId: string): Promise<CodeSnapshot>;
  write(projectId: string, changes: HandoffWrite): Promise<void>;
}

export interface BundleFile {
  path: string;
  data: Uint8Array;
}

export interface HandoffFiles {
  bundle(projectFolder: string): Promise<BundleFile[]>;
}

export interface FolderOpener {
  open(folder: string, codeFolder: string): Promise<void>;
}

export interface DeployTargets {
  of(projectFolder: string): Promise<DeployTarget>;
}

export const NO_DEPLOY_TARGETS: DeployTargets = { of: async () => ({ region: null, account: null }) };
