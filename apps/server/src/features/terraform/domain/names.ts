import { BLOCK_NAME_MAX, blockLabel, kebab, pascal, physicalName, snakeCase, toIdentifier, uniqueBlockIdentifiers, sanitizeNameText, type DiagramNode } from "@bifrost/shared";
import type { NamedNode } from "./model.js";

export { kebab, pascal, snakeCase, toIdentifier };

export const TERRAFORM_PROJECT_PREFIX = "${var.project}";

export function nameNodes(nodes: DiagramNode[]): NamedNode[] {
  const ids = uniqueBlockIdentifiers(nodes);
  return nodes.map((node, i) => {
    const tfName = ids[i] ?? snakeCase(node.kind);
    return {
      node,
      kind: node.kind,
      label: sanitizeNameText(blockLabel(node), BLOCK_NAME_MAX) || blockLabel({ kind: node.kind }),
      tfName,
      awsName: physicalName(node.properties, tfName, TERRAFORM_PROJECT_PREFIX),
      envPrefix: tfName.toUpperCase(),
      statementId: pascal(tfName),
    };
  });
}
