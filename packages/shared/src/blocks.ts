import { BLOCK_KINDS, BLOCK_DEFINITIONS, mapKinds, type BlockKind } from "./blocks/registry.js";
import type { BlockCategory, BlockSpec } from "./blocks/kind.js";

export { BLOCK_CATEGORIES, type BlockCategory, type BlockSpec } from "./blocks/kind.js";
export { BLOCK_DEFINITIONS, BLOCK_KINDS, blockDefinition, kindsOfProvider, type AnyBlockDefinition, type BlockKind } from "./blocks/registry.js";

export const BLOCKS: { readonly [K in BlockKind]: BlockSpec } = mapKinds((kind) => BLOCK_DEFINITIONS[kind].spec);

export const kindsInCategory = (category: BlockCategory): BlockKind[] => BLOCK_KINDS.filter((k) => BLOCKS[k].category === category);

export function isBlockKind(value: unknown): value is BlockKind {
  return typeof value === "string" && Object.hasOwn(BLOCKS, value);
}
