import type { ConnectionKind } from "@bifrost/shared";
import type { Item, Value } from "#server/features/terraform/domain/hcl.js";
import type { Chunk, Connection, NamedNode, Topology } from "#server/features/terraform/domain/model.js";

export interface Output {
  suffix: string;
  value: Value;
  description: string;
}

export interface AccessGrantBase {
  env: Array<[string, Value]>;
  summary: string;
}

export type CommonNeed = "archive" | "codeDir";

export interface ConnectionTerraform {
  resources(t: Topology, c: Connection): Item[];
  summary(c: Connection): string;
  shapes(c: Connection): NamedNode[];
}

export abstract class BlockTerraform<Grant extends AccessGrantBase, Need extends string> {
  readonly connections: Readonly<Partial<Record<ConnectionKind, ConnectionTerraform>>> = {};

  abstract resources(t: Topology, n: NamedNode): Item[];

  abstract outputs(n: NamedNode, t: Topology): Output[];

  chunks(_t: Topology, _n: NamedNode): Chunk[] {
    return [];
  }

  warnings(_t: Topology, _n: NamedNode): string[] {
    return [];
  }

  blockers(_t: Topology, _n: NamedNode): string[] {
    return [];
  }

  needs(_n: NamedNode): readonly Need[] {
    return [];
  }

  grant(to: NamedNode, _from: NamedNode): Grant {
    throw new Error(`no access grant for ${to.kind}`);
  }
}
