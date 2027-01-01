import { BLOCK_DEFINITIONS, BLOCK_KINDS, completeDefinition, type BlockDefinitions, type BlockKind, type KindsWhere } from "./blocks/registry.js";
import { isRec, ShapeError } from "./blocks/fields.js";
import type { PropertiesOfDefinition, PropertyErrors, SettingsOfDefinition } from "./blocks/kind.js";
import { fittedDerivedName, kebab } from "./naming.js";

export * from "./blocks/common.js";
export * from "./blocks/aws/index.js";
export * from "./blocks/external-service.js";
export * from "./blocks/google/index.js";
export type { PropertyErrors, Settings } from "./blocks/kind.js";

export type BlockProperties = { [K in BlockKind]: PropertiesOfDefinition<BlockDefinitions[K]> }[BlockKind];
export type PropertiesOf<K extends BlockKind> = Extract<BlockProperties, { kind: K }>;

export type SettingsOf<K extends BlockKind> = SettingsOfDefinition<BlockDefinitions[K]>;

export function settingsOf<K extends BlockKind>(kind: K, properties: BlockProperties | undefined): SettingsOf<K> {
  const own = properties?.kind === kind ? properties : undefined;
  return (BLOCK_DEFINITIONS[kind].settings as (p?: BlockProperties) => SettingsOf<K>)(own);
}

type KindWithDefaults = KindsWhere<{ defaults: object }>;

export const DEFAULTS = Object.fromEntries(
  BLOCK_KINDS.flatMap((kind) => {
    const definition = BLOCK_DEFINITIONS[kind];
    return "defaults" in definition ? [[kind, definition.defaults]] : [];
  }),
) as { [K in KindWithDefaults]: Extract<BlockDefinitions[K], { defaults: object }>["defaults"] };

export function physicalNameOverride(properties: BlockProperties | undefined): string | undefined {
  if (!properties) return undefined;
  const field = completeDefinition(properties.kind).nameField;
  return field ? ((properties as unknown as Record<string, string | undefined>)[field] ?? undefined) : undefined;
}

export function derivedPhysicalName(properties: BlockProperties | undefined, identifier: string, prefix: string, kind: BlockKind | undefined = properties?.kind): string {
  const limits = kind && completeDefinition(kind).derivedName;
  if (limits) return fittedDerivedName(prefix, identifier, limits);
  const suffix = properties ? completeDefinition(properties.kind).physicalSuffix(properties) : "";
  return `${prefix}-${kebab(identifier)}${suffix}`;
}

export function physicalName(properties: BlockProperties | undefined, identifier: string, prefix: string, kind: BlockKind | undefined = properties?.kind): string {
  return physicalNameOverride(properties) || derivedPhysicalName(properties, identifier, prefix, kind);
}

export function validateProperties(p: BlockProperties): PropertyErrors {
  const errors: PropertyErrors = {};
  completeDefinition(p.kind).validate(p, errors);
  return errors;
}

export type PropertiesParseResult = { ok: true; properties: BlockProperties } | { ok: false; error: string };

export function parseBlockProperties(kind: BlockKind, input: unknown): PropertiesParseResult {
  if (!isRec(input)) return { ok: false, error: "properties must be an object" };
  if (input.kind !== kind) return { ok: false, error: `properties.kind must be "${kind}"` };
  try {
    const properties = completeDefinition(kind).parse(input);
    const errors = Object.entries(validateProperties(properties));
    if (errors.length) return { ok: false, error: errors.map(([field, message]) => `${field}: ${message}`).join(" ") };
    return { ok: true, properties };
  } catch (err) {
    if (err instanceof ShapeError) return { ok: false, error: err.message };
    throw err;
  }
}

export const hasOverrides = (p: BlockProperties | undefined): boolean => !!p && Object.keys(p).some((k) => k !== "kind");
