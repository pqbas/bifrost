import { BLOCKS, BLOCK_CATEGORIES, BLOCK_KINDS, COMPUTE_KINDS, allowedTargets, propertyFields, type BlockKind, type PropertyField } from "@bifrost/shared";

const describeField = (name: string, field: PropertyField): string => {
  const parts = [field.type === "enum" ? (field.values ?? []).join(" | ") : field.type];
  if (field.range) parts.push(`${field.range[0]}..${field.range[1]}`);
  if (field.default !== undefined) parts.push(`default ${JSON.stringify(field.default)}`);
  return `    - ${name} (${parts.join(", ")}): ${field.hint}`;
};

export const connectionLine = (kind: BlockKind): string => {
  const targets = allowedTargets(kind);
  return targets.length ? `${kind} -> ${targets.join(", ")}` : `${kind} -> (starts no connections, only receives them)`;
};

export const kindLine = (kind: BlockKind): string => `${kind}: ${BLOCKS[kind].label} (${BLOCKS[kind].tech}), ${BLOCKS[kind].description}`;

export function connectionRules(): string {
  return BLOCK_KINDS.map(connectionLine).join("\n");
}

export function blockCatalog(kinds: readonly BlockKind[] = BLOCK_KINDS): string {
  return kinds
    .map((kind) => {
      const fields = Object.entries(propertyFields(kind));
      return [
        `- ${kindLine(kind)}`,
        `  Category: ${BLOCK_CATEGORIES[BLOCKS[kind].category]}.`,
        `  Can connect to: ${allowedTargets(kind).join(", ") || "nothing, only receives arrows"}.`,
        fields.length ? `  Properties (all optional):\n${fields.map(([n, f]) => describeField(n, f)).join("\n")}` : "  No properties.",
      ].join("\n");
    })
    .join("\n");
}

export const DESIGN_RULES = [
  "Arrows point in the direction the call or event flows: API Gateway -> Lambda, SQS -> the Lambda that consumes it, Lambda -> the DynamoDB it uses.",
  `An arrow from ${COMPUTE_KINDS.join(", ")} to a data, messaging or AI service gives that compute access to it (IAM, environment variables, port).`,
  "Every SQS queue gets a dead-letter queue, and its consuming Lambda reports partial batch failures.",
  "Networked blocks use the account's default VPC.",
].join("\n");

export function fullCatalog(): string {
  return [
    "# Bifrost blocks",
    blockCatalog(),
    "",
    "# Allowed connections (source -> targets)",
    connectionRules(),
    "",
    "# Design rules",
    DESIGN_RULES,
  ].join("\n");
}
