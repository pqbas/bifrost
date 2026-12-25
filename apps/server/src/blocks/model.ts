import type { BlockKind, ConnectionKind, RuntimeFamily } from "@bifrost/shared";
import type { Item, Value } from "../features/terraform/domain/hcl.js";
import type { Connection, NamedNode, Topology } from "../features/terraform/domain/model.js";
import type { DocInput } from "../features/handoff/domain/doc-kit.js";
import type { Place, TriggerFact, TriggerKind } from "../features/handoff/domain/context.js";
import type { Starter } from "../features/handoff/domain/model.js";

export interface Output {
  suffix: string;
  value: Value;
  description: string;
}

export interface AccessGrant {
  statements: Value[];
  env: Array<[string, Value]>;
  port?: number;
  summary: string;
}

export type TerraformNeed = "archive" | "logRetention" | "codeDir";

export interface ConnectionTerraform {
  resources(t: Topology, c: Connection): Item[];
  summary(c: Connection): string;
  shapes(c: Connection): NamedNode[];
}

export interface TerraformBehavior {
  resources(t: Topology, n: NamedNode): Item[];
  outputs(n: NamedNode): Output[];
  warnings?(t: Topology, n: NamedNode): string[];
  grant?(to: NamedNode): AccessGrant;
  securityGroup?: (t: Topology, n: NamedNode) => boolean;
  privateNetwork?: boolean;
  roleNoun?: string;
  needs?: readonly TerraformNeed[];
  connections?: Partial<Record<ConnectionKind, ConnectionTerraform>>;
}

export interface EnvMeaning {
  meaning: string;
  example: string;
}

export type HintBuilder = (env: (suffix: string) => string) => string[];

export interface ConnectionHandoff {
  effect(c: Connection): string;
  trigger(c: Connection): TriggerKind | null;
}

export interface HandoffBehavior {
  doc?(input: DocInput): string;
  summary?(t: Topology, n: NamedNode): string;
  starter?(t: Topology, n: NamedNode, place: Place): Starter;
  placeholder?(n: NamedNode): boolean;
  accessTrigger?: TriggerKind;
  buildRank?: number;
  arn?(name: string, place: Place, account: string): string;
  env?: Readonly<Record<string, (to: NamedNode, place: Place) => EnvMeaning>>;
  sdk?: Readonly<Record<RuntimeFamily, HintBuilder>>;
  sampleEvent?(t: Topology, trigger: TriggerFact, place: Place): unknown;
  connections?: Partial<Record<ConnectionKind, ConnectionHandoff>>;
}

export interface ServerBlock {
  kind: BlockKind;
  terraform: TerraformBehavior;
  handoff: HandoffBehavior;
}

export interface TerraformProvider {
  requiredProvider: [string, Value];
  providerBlock: Item;
  variables: Item[];
}
