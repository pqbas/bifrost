import type { CloudProvider } from "../providers.js";
import { AWS_BLOCKS } from "./aws/index.js";

export const BLOCK_DEFINITIONS = { ...AWS_BLOCKS } as const;

export type BlockDefinitions = typeof BLOCK_DEFINITIONS;
export type BlockKind = keyof BlockDefinitions;
export type AnyBlockDefinition = BlockDefinitions[BlockKind];

export const BLOCK_KINDS = Object.keys(BLOCK_DEFINITIONS) as BlockKind[];

export const blockDefinition = <K extends BlockKind>(kind: K): BlockDefinitions[K] => BLOCK_DEFINITIONS[kind];

export const kindsOfProvider = (provider: CloudProvider): BlockKind[] => BLOCK_KINDS.filter((k) => BLOCK_DEFINITIONS[k].provider === provider);

export function mapKinds<V>(build: (kind: BlockKind) => V): Record<BlockKind, V> {
  return Object.fromEntries(BLOCK_KINDS.map((k) => [k, build(k)])) as Record<BlockKind, V>;
}

export type KindsWhere<Shape> = { [K in BlockKind]: BlockDefinitions[K] extends Shape ? K : never }[BlockKind];
