import { checkInt, checkName, choice, compact, lowerHyphenName, number, overridesOf, text } from "../fields.js";
import { derivedGoogleName } from "./names.js";
import { defineGoogleBlock } from "./contract.js";
import type { Settings } from "../kind.js";

export const MEMORYSTORE_VERSIONS = ["7.2", "7.0", "6.x"] as const;
export type MemorystoreVersion = (typeof MEMORYSTORE_VERSIONS)[number];
export const MEMORYSTORE_TIERS = ["basic", "standard"] as const;
export type MemorystoreTier = (typeof MEMORYSTORE_TIERS)[number];

export interface MemorystoreProperties {
  kind: "memorystore";
  instanceName?: string;
  redisVersion?: MemorystoreVersion;
  tier?: MemorystoreTier;
  memorySizeGb?: number;
}

export type MemorystoreSettings = Settings<MemorystoreProperties, "instanceName">;

export const MEMORYSTORE_SIZE_LIMITS = [1, 300] as const;

const NAME_MAX = 40;
const defaults = { redisVersion: "7.2", tier: "basic", memorySizeGb: 1 } as const satisfies Omit<MemorystoreSettings, "instanceName">;

export const memorystoreSettings = (p?: MemorystoreProperties): MemorystoreSettings => ({ ...defaults, ...overridesOf(p) });

export const memorystoreBlock = defineGoogleBlock<MemorystoreProperties, MemorystoreSettings>()({
  kind: "memorystore",
  provider: "gcp",
  spec: {
    label: "Memorystore",
    tech: "Redis",
    terraformType: "google_redis_instance",
    description: "Managed Redis cache in the project's default network, with password.",
    category: "data",
  },
  defaults,
  settings: memorystoreSettings,
  nameField: "instanceName",
  derivedName: { max: NAME_MAX },
  fields: {
    instanceName: derivedGoogleName("the instance"),
    redisVersion: { type: "enum", hint: "Redis version.", values: MEMORYSTORE_VERSIONS, default: defaults.redisVersion },
    tier: { type: "enum", hint: "basic has one node, standard adds a replica in another zone.", values: MEMORYSTORE_TIERS, default: defaults.tier },
    memorySizeGb: { type: "integer", hint: "Memory in GiB.", range: MEMORYSTORE_SIZE_LIMITS, default: defaults.memorySizeGb },
  },
  parse: (i) =>
    compact<MemorystoreProperties>({
      kind: "memorystore",
      instanceName: text(i, "instanceName"),
      redisVersion: choice(i, "redisVersion", MEMORYSTORE_VERSIONS),
      tier: choice(i, "tier", MEMORYSTORE_TIERS),
      memorySizeGb: number(i, "memorySizeGb"),
    }),
  validate: (p, errors) => {
    checkName(errors, "instanceName", p.instanceName, lowerHyphenName(NAME_MAX));
    if (p.redisVersion !== undefined && !MEMORYSTORE_VERSIONS.includes(p.redisVersion)) errors.redisVersion = "Unsupported version.";
    if (p.tier !== undefined && !MEMORYSTORE_TIERS.includes(p.tier)) errors.tier = "Unsupported tier.";
    checkInt(errors, "memorySizeGb", p.memorySizeGb, MEMORYSTORE_SIZE_LIMITS);
  },
  handoff: "config",
  wiring: { targets: {} },
});
