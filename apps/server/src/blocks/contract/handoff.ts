import { cloudOfKind, DEFAULT_PROVIDER, type CloudProvider, type ConnectionKind, type RuntimeFamily } from "@bifrost/shared";
import type { Place, TriggerFact } from "#server/features/handoff/domain/context.js";
import type { DocInput } from "#server/features/handoff/domain/doc-kit.js";
import type { Starter } from "#server/features/handoff/domain/model.js";
import type { Connection, NamedNode, Topology } from "#server/features/terraform/domain/model.js";

export interface EnvMeaning {
  meaning: string;
  example: string;
}

export type EnvMeanings = Readonly<Record<string, (to: NamedNode, place: Place) => EnvMeaning>>;

export type HintBuilder = (env: (suffix: string) => string, to: NamedNode) => string[];

export type SdkHints = Readonly<Record<RuntimeFamily, HintBuilder>>;

export interface ConnectionHandoff<Trigger extends string> {
  effect(c: Connection): string;
  trigger(c: Connection): Trigger | null;
}

export abstract class BlockHandoff<Trigger extends string> {
  readonly accessTrigger: Trigger | null = null;

  readonly buildRank: number = -1;

  readonly connections: Readonly<Partial<Record<ConnectionKind, ConnectionHandoff<Trigger>>>> = {};

  abstract doc(input: DocInput): string | null;

  abstract summary(t: Topology, n: NamedNode): string | null;

  physicalName(_n: NamedNode): string | undefined {
    return undefined;
  }

  starter(_t: Topology, _n: NamedNode, _place: Place): Starter {
    return { entry: null, files: [] };
  }

  placeholder(_n: NamedNode): boolean | undefined {
    return undefined;
  }

  cloud(_t: Topology, n: NamedNode): CloudProvider {
    return cloudOfKind(n.kind) ?? DEFAULT_PROVIDER;
  }

  env(): EnvMeanings {
    return {};
  }

  sdk(): SdkHints | null {
    return null;
  }

  sampleEvent(_t: Topology, _trigger: TriggerFact, _place: Place): unknown {
    return undefined;
  }
}
