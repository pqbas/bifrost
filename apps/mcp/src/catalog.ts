import { BLOCKS, BLOCK_CATEGORIES, BLOCK_KINDS, COMPUTE_KINDS, allowedTargets, propertyFields, type BlockKind, type PropertyField } from "@bifrost/shared";

const describeField = (name: string, field: PropertyField): string => {
  const parts = [field.type === "enum" ? (field.values ?? []).join(" | ") : field.type];
  if (field.range) parts.push(`${field.range[0]}..${field.range[1]}`);
  if (field.default !== undefined) parts.push(`por defecto ${JSON.stringify(field.default)}`);
  return `    - ${name} (${parts.join(", ")}): ${field.hint}`;
};

export const connectionLine = (kind: BlockKind): string => {
  const targets = allowedTargets(kind);
  return targets.length ? `${kind} -> ${targets.join(", ")}` : `${kind} -> (no inicia conexiones, solo las recibe)`;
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
        `  Categoría: ${BLOCK_CATEGORIES[BLOCKS[kind].category]}.`,
        `  Puede conectar a: ${allowedTargets(kind).join(", ") || "nada, solo recibe flechas"}.`,
        fields.length ? `  Propiedades (todas opcionales):\n${fields.map(([n, f]) => describeField(n, f)).join("\n")}` : "  Sin propiedades.",
      ].join("\n");
    })
    .join("\n");
}

export const DESIGN_RULES = [
  "Las flechas van en la dirección en que fluye la llamada o el evento: API Gateway -> Lambda, SQS -> Lambda que consume, Lambda -> DynamoDB que usa.",
  `Una flecha desde ${COMPUTE_KINDS.join(", ")} hacia un servicio de datos, mensajería o IA da a ese cómputo acceso (IAM, variables de entorno, puerto).`,
  "Cada cola SQS lleva una cola de mensajes fallidos y su Lambda consumidora reporta fallos parciales del lote.",
  "Los bloques con red usan la VPC por defecto de la cuenta.",
].join("\n");

export function fullCatalog(): string {
  return [
    "# Bloques de Bifrost",
    blockCatalog(),
    "",
    "# Conexiones permitidas (origen -> destinos)",
    connectionRules(),
    "",
    "# Reglas de diseño",
    DESIGN_RULES,
  ].join("\n");
}
