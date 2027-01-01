import { BLOCK_KINDS, type BlockKind } from "../../blocks.js";
import { AWS_ACCESS_TARGETS } from "../../blocks/aws/access.js";
import { AWS_BLOCKS, type AwsKind } from "../../blocks/aws/index.js";

export type ComputeKind = { [K in AwsKind]: (typeof AWS_BLOCKS)[K]["wiring"] extends { compute: true } ? K : never }[AwsKind];

export const COMPUTE_KINDS = (Object.keys(AWS_BLOCKS) as AwsKind[]).filter((k): k is ComputeKind => "compute" in AWS_BLOCKS[k].wiring);
export const isCompute = (kind: BlockKind): kind is ComputeKind => (COMPUTE_KINDS as readonly BlockKind[]).includes(kind);

export type AccessTarget = keyof typeof AWS_ACCESS_TARGETS;
export const ACCESS_TARGETS = BLOCK_KINDS.filter((k): k is AccessTarget => Object.hasOwn(AWS_ACCESS_TARGETS, k));
