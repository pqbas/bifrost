import { serverBlock } from "../../../blocks/registry.js";
import type { NamedNode, Topology } from "../../terraform/domain/model.js";
import { code, folderOf, GENERATED_NOTE, sections, title, type DocInput } from "./doc-kit.js";

export { connectionEffect, type DocInput } from "./doc-kit.js";

export function blockDoc(input: DocInput): string {
  return serverBlock(input.n.kind).handoff.doc?.(input) ?? sections(`# ${title(input.n)}`, GENERATED_NOTE);
}

export const blockSummary = (t: Topology, n: NamedNode): string => serverBlock(n.kind).handoff.summary?.(t, n) ?? "";

export function orphanDoc(slug: string): string {
  return sections(
    `# Carpeta ${code(folderOf(slug))} sin bloque`,
    "> Bifrost genera este documento.",
    "El bloque de esta carpeta ya no está en el diagrama. Bifrost no borra el código de nadie, así que la carpeta queda aquí y ya no se despliega. Bórrala a mano cuando ya no la necesites.",
  );
}
