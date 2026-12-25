import { codeSlug, handoffModeOf, ZIP_EXCLUDES } from "@bifrost/shared";
import { str, strList, type Value } from "./hcl.js";
import { usesNeed } from "../../../blocks/registry.js";
import type { CodeFolder, CodeLayout, NamedNode, Topology } from "./model.js";

export const CODE_DIR_VARIABLE = "code_dir";
export const CODE_DIR_DEFAULT = "../code";

export function defaultCodeLayout(nodes: readonly NamedNode[]): CodeLayout {
  return new Map(nodes.filter((n) => handoffModeOf(n.kind)).map((n) => [n.node.id, { slug: codeSlug(n.tfName) }]));
}

export const usesCodeFolders = (nodes: readonly NamedNode[]): boolean => usesNeed(nodes, "codeDir");

export function codeFolder(t: Topology, n: NamedNode): CodeFolder {
  return t.code.get(n.node.id) ?? { slug: codeSlug(n.tfName) };
}

export const codePath = (t: Topology, n: NamedNode, file?: string): string =>
  `\${path.module}/\${var.${CODE_DIR_VARIABLE}}/${codeFolder(t, n).slug}${file ? `/${file}` : ""}`;

export const codePathValue = (t: Topology, n: NamedNode, file?: string): Value => str(codePath(t, n, file));

export const zipExcludes = (): Value => strList([...ZIP_EXCLUDES]);

export function missingFile(t: Topology, n: NamedNode, candidates: readonly string[]): boolean {
  const files = codeFolder(t, n).files;
  return files !== undefined && !candidates.some((c) => files.includes(c));
}

export const sfnTemplateVariable = (lambda: NamedNode): string => `${lambda.tfName}_arn`;
