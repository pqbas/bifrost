import { CODE_DIR, HANDOFF_FILE } from "@bifrost/shared";
import { MANIFEST_FILE, type CodeSnapshot } from "#server/features/handoff/domain/model.js";
import type { ChangedPath } from "./model.js";

export const GITIGNORE_FILE = ".gitignore";
export const README_FILE = "README.md";
const TERRAFORM_DIR = "terraform";
const MANIFEST_PATH = `${CODE_DIR}/${MANIFEST_FILE}`;
const BLOCK_DOC = new RegExp(`^${CODE_DIR}/[^/]+/${HANDOFF_FILE.replace(".", "\\.")}$`);

export function inPublishedScope(path: string): boolean {
  if ([GITIGNORE_FILE, README_FILE, HANDOFF_FILE].includes(path)) return true;
  return path.startsWith(`${CODE_DIR}/`) || path.startsWith(`${TERRAFORM_DIR}/`);
}

export function isRegenerated(path: string): boolean {
  return path === HANDOFF_FILE || path === MANIFEST_PATH || BLOCK_DOC.test(path) || path.startsWith(`${TERRAFORM_DIR}/`);
}

export function pristineStarters(snapshot: CodeSnapshot): Set<string> {
  const pristine = new Set<string>();
  for (const entry of Object.values(snapshot.manifest.blocks)) {
    const files = snapshot.folders[entry.slug] ?? {};
    for (const [file, hash] of Object.entries(entry.starter)) if (files[file] === hash) pristine.add(`${CODE_DIR}/${entry.slug}/${file}`);
  }
  return pristine;
}

export interface ClassifiedChanges {
  bifrost: string[];
  other: string[];
}

function isBifrostChange(change: ChangedPath, pristine: ReadonlySet<string>): boolean {
  if (isRegenerated(change.path) || change.path === GITIGNORE_FILE || change.path === README_FILE) return true;
  if (!change.path.startsWith(`${CODE_DIR}/`)) return false;
  return change.deleted || pristine.has(change.path);
}

export function classifyChanges(changes: readonly ChangedPath[], snapshot: CodeSnapshot): ClassifiedChanges {
  const pristine = pristineStarters(snapshot);
  const scoped = changes.filter((c) => inPublishedScope(c.path));
  return {
    bifrost: scoped.filter((c) => isBifrostChange(c, pristine)).map((c) => c.path),
    other: scoped.filter((c) => !isBifrostChange(c, pristine)).map((c) => c.path),
  };
}
