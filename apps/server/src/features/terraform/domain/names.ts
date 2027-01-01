import { BLOCK_NAME_MAX, blockLabel, kebab, pascal, physicalName, snakeCase, toIdentifier, DEFAULT_PROJECT, uniqueBlockIdentifiers, sanitizeNameText, type DiagramNode } from "@bifrost/shared";
import { terraformProviderOf } from "../../../blocks/providers.js";
import type { NamedNode } from "./model.js";

export { kebab, pascal, snakeCase, toIdentifier };

/** `project` is the slug that each cloud turns into the prefix of its names. */
export function nameNodes(nodes: DiagramNode[], project = DEFAULT_PROJECT): NamedNode[] {
  const ids = uniqueBlockIdentifiers(nodes);
  return nodes.map((node, i) => {
    const tfName = ids[i] ?? snakeCase(node.kind);
    return {
      node,
      kind: node.kind,
      label: sanitizeNameText(blockLabel(node), BLOCK_NAME_MAX) || blockLabel({ kind: node.kind }),
      tfName,
      resourceName: physicalName(node.properties, tfName, terraformProviderOf(node.kind).namePrefix(project), node.kind),
      envPrefix: tfName.toUpperCase(),
    };
  });
}
