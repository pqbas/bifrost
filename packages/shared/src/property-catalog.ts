import { BLOCK_DEFINITIONS, BLOCK_KINDS, type BlockKind } from "./blocks/registry.js";
import { isRec } from "./blocks/fields.js";
import type { FieldsOf, PropertyField } from "./blocks/kind.js";
import type { PropertiesOf } from "./properties.js";
import { KEY_TYPES } from "./blocks/common.js";

export type { PropertyField, PropertyType } from "./blocks/kind.js";

export const PROPERTY_CATALOG = Object.fromEntries(BLOCK_KINDS.map((kind) => [kind, BLOCK_DEFINITIONS[kind].fields])) as {
  [K in BlockKind]: FieldsOf<PropertiesOf<K>>;
};

export const propertyFields = (kind: BlockKind): Record<string, PropertyField> => PROPERTY_CATALOG[kind] as Record<string, PropertyField>;

export function propertyShapeProblem(field: PropertyField, value: unknown): string | null {
  switch (field.type) {
    case "string":
      return typeof value === "string" ? null : "Debe ser un texto.";
    case "integer":
      return typeof value === "number" && Number.isFinite(value) ? null : "Debe ser un número.";
    case "boolean":
      return typeof value === "boolean" ? null : "Debe ser true o false.";
    case "enum":
      return typeof value === "string" && (field.values ?? []).includes(value) ? null : `Debe ser uno de: ${(field.values ?? []).join(", ")}.`;
    case "keyAttribute":
      return isRec(value) && typeof value.name === "string" && (KEY_TYPES as readonly unknown[]).includes(value.type)
        ? null
        : `Debe ser {name, type} con type en ${KEY_TYPES.join(", ")}.`;
    case "envVars":
      return Array.isArray(value) && value.every((e) => isRec(e) && typeof e.key === "string" && typeof e.value === "string") ? null : "Debe ser una lista de {key, value} de texto.";
  }
}

export const KINDS_WITH_PROPERTIES = BLOCK_KINDS.filter((k) => Object.keys(PROPERTY_CATALOG[k]).length > 0);
