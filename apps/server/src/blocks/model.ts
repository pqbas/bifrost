import type { AwsKind, BlockKind, GoogleKind } from "@bifrost/shared";
import type { Item, Value } from "../features/terraform/domain/hcl.js";
import type { Chunk, Connection, NamedNode, Topology } from "../features/terraform/domain/model.js";
import type { TriggerKind } from "../features/handoff/domain/context.js";
import type { AwsAccessGrant, AwsBlockHandoff, AwsBlockTerraform, AwsNeed } from "./aws/contract.js";
import type { BlockHandoff } from "./contract/handoff.js";
import type { BlockTerraform } from "./contract/terraform.js";
import type { GoogleAccessGrant, GoogleBlockHandoff, GoogleBlockTerraform, GoogleNeed } from "./google/contract.js";

export type AccessGrant = AwsAccessGrant | GoogleAccessGrant;

export type TerraformNeed = AwsNeed | GoogleNeed;

export type AnyBlockTerraform = BlockTerraform<AccessGrant, TerraformNeed>;

export type AnyBlockHandoff = BlockHandoff<TriggerKind>;

export interface ServerBlock<K extends BlockKind = BlockKind, Terraform extends AnyBlockTerraform = AnyBlockTerraform, Handoff extends AnyBlockHandoff = AnyBlockHandoff> {
  readonly kind: K;
  readonly terraform: Terraform;
  readonly handoff: Handoff;
}

export type AwsServerBlock<K extends AwsKind = AwsKind> = ServerBlock<K, AwsBlockTerraform, AwsBlockHandoff>;

export type GoogleServerBlock<K extends GoogleKind = GoogleKind> = ServerBlock<K, GoogleBlockTerraform, GoogleBlockHandoff>;

export type ServerBlocks = { readonly [K in BlockKind]: ServerBlock<K> };

export type AwsServerBlocks = { readonly [K in AwsKind]: AwsServerBlock<K> };

export type GoogleServerBlocks = { readonly [K in GoogleKind]: GoogleServerBlock<K> };

export type RequiredProvider = [name: string, source: Value];

export interface ProviderDeclaration {
  requiredProvider: RequiredProvider;
  providerBlock(projectId?: string): Item;
}

/** A file of one cloud, written before `main.tf` or after `wiring.tf`. Without chunks it is left out. */
export interface CloudFile {
  name: string;
  chunks: Chunk[];
  placement: "beforeMain" | "afterWiring";
}

export interface TerraformProvider extends ProviderDeclaration {
  variables: Item[];
  /** Variables that only some blocks need. */
  optionalVariables?(nodes: readonly NamedNode[]): Item[];
  /** Providers declared next to the main one when a block or a deployed resource needs them. */
  extraProviders?(nodes: readonly NamedNode[], trackedTypes: readonly string[]): ProviderDeclaration[];
  /** Providers that need no configuration. */
  helperProviders?(nodes: readonly NamedNode[]): RequiredProvider[];
  files?(t: Topology, nodes: readonly NamedNode[]): CloudFile[];
  /** Characters the project name can have after its first letter. */
  projectLength: { min: number; max: number };
  /** Goes between the two blocks in the Terraform name of a wire. */
  wireSeparator: string;
  /** Prefix of the names of the resources, from the slug of the project. */
  namePrefix(project: string): string;
  /** Resources that open the way for an access wire, besides its permissions. */
  accessResources(c: Connection): Item[];
  /** Who receives the permissions of a block, as said in the comment of a wire. */
  granteeText(from: NamedNode): string;
}
