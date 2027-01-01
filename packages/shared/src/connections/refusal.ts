import type { BlockKind } from "../blocks.js";

/** What a cloud needs to know about the wires to explain why one is refused. */
export interface WireRules {
  labelOf: (kind: BlockKind) => string;
  belongsToCloud: (kind: BlockKind) => boolean;
  allowedTargets: (from: BlockKind) => BlockKind[];
  /** Blocks of the refusing cloud that can draw an arrow to this one. */
  allowedSources: (to: BlockKind) => BlockKind[];
  orList: (kinds: readonly BlockKind[]) => string;
}

export type RefusalReason = (from: BlockKind, to: BlockKind, rules: WireRules) => string;
