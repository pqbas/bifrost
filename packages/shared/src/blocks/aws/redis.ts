import { checkName, choice, compact, lowerHyphenName, overridesOf, text } from "../fields.js";
import { derivedName } from "./fields.js";
import { defineAwsBlock } from "./contract.js";
import type { Settings } from "../kind.js";
import { receiverOnlyReason } from "./receivers.js";

export const REDIS_NODE_TYPES = ["cache.t4g.micro", "cache.t4g.small", "cache.t3.micro", "cache.t3.small"] as const;
export type RedisNodeType = (typeof REDIS_NODE_TYPES)[number];
export const REDIS_ENGINE_VERSIONS = ["7.1", "6.2"] as const;
export type RedisEngineVersion = (typeof REDIS_ENGINE_VERSIONS)[number];

export interface RedisProperties {
  kind: "redis";
  clusterId?: string;
  nodeType?: RedisNodeType;
  engineVersion?: RedisEngineVersion;
}

export type RedisSettings = Settings<RedisProperties, "clusterId">;

const defaults = { nodeType: "cache.t4g.micro", engineVersion: "7.1" } as const satisfies Omit<RedisSettings, "clusterId">;

export const redisSettings = (p?: RedisProperties): RedisSettings => ({ ...defaults, ...overridesOf(p) });

const label = "ElastiCache";

export const redisBlock = defineAwsBlock<RedisProperties, RedisSettings>()({
  kind: "redis",
  provider: "aws",
  spec: {
    label,
    tech: "Redis",
    terraformType: "aws_elasticache_cluster",
    description: "In-memory Redis cache.",
    category: "data",
  },
  defaults,
  settings: redisSettings,
  nameField: "clusterId",
  fields: {
    clusterId: derivedName("the cluster"),
    nodeType: { type: "enum", hint: "Node type.", values: REDIS_NODE_TYPES, default: defaults.nodeType },
    engineVersion: { type: "enum", hint: "Redis version.", values: REDIS_ENGINE_VERSIONS, default: defaults.engineVersion },
  },
  parse: (i) =>
    compact<RedisProperties>({
      kind: "redis",
      clusterId: text(i, "clusterId"),
      nodeType: choice(i, "nodeType", REDIS_NODE_TYPES),
      engineVersion: choice(i, "engineVersion", REDIS_ENGINE_VERSIONS),
    }),
  validate: (p, errors) => {
    checkName(errors, "clusterId", p.clusterId, lowerHyphenName(40));
    if (p.nodeType !== undefined && !REDIS_NODE_TYPES.includes(p.nodeType)) errors.nodeType = "Unsupported type.";
    if (p.engineVersion !== undefined && !REDIS_ENGINE_VERSIONS.includes(p.engineVersion)) errors.engineVersion = "Unsupported version.";
  },
  handoff: null,
  wiring: { targets: {}, sendReason: receiverOnlyReason(label) },
});
