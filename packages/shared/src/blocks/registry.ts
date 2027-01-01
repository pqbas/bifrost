import type { CloudProvider } from "../providers.js";
import type { BlockProperties } from "../properties.js";
import { externalServiceBlock } from "./external-service.js";
import { AWS_BLOCKS } from "./aws/index.js";
import { GCP_BLOCKS } from "./google/index.js";
import { DEFINITION_DEFAULTS, type BlockDefinition, type BlockWiring, type DerivedNameLimits } from "./kind.js";

export const BLOCK_DEFINITIONS = { ...AWS_BLOCKS, ...GCP_BLOCKS, externalService: externalServiceBlock } as const;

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

export interface CompleteDefinition extends Omit<BlockDefinition<BlockProperties, unknown>, keyof typeof DEFINITION_DEFAULTS> {
  readonly defaults: object;
  readonly nameField: string | null;
  readonly derivedName: DerivedNameLimits | null;
  readonly physicalSuffix: (p: BlockProperties) => string;
  readonly displayLabel: ((p: BlockProperties | undefined) => string) | null;
  readonly wiring: Required<BlockWiring<BlockProperties>>;
}

const COMPLETE = mapKinds((kind): CompleteDefinition => {
  const own = BLOCK_DEFINITIONS[kind] as unknown as Omit<BlockDefinition<BlockProperties, unknown>, "nameField"> & { readonly nameField?: string };
  return { ...DEFINITION_DEFAULTS, ...own, wiring: { ...DEFINITION_DEFAULTS.wiring, ...own.wiring } };
});

export const completeDefinition = (kind: BlockKind): CompleteDefinition => COMPLETE[kind];
