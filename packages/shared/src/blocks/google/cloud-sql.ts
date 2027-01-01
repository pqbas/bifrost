import { checkInt, checkName, choice, compact, lowerHyphenName, number, overridesOf, pattern, text } from "../fields.js";
import { derivedGoogleName } from "./names.js";
import { defineGoogleBlock } from "./contract.js";
import type { Settings } from "../kind.js";

export const CLOUD_SQL_VERSIONS = ["17", "16", "15"] as const;
export type CloudSqlVersion = (typeof CLOUD_SQL_VERSIONS)[number];
export const CLOUD_SQL_TIERS = ["db-f1-micro", "db-g1-small", "db-custom-1-3840", "db-custom-2-7680"] as const;
export type CloudSqlTier = (typeof CLOUD_SQL_TIERS)[number];

export interface CloudSqlProperties {
  kind: "cloudSql";
  instanceName?: string;
  engineVersion?: CloudSqlVersion;
  tier?: CloudSqlTier;
  storageGb?: number;
  databaseName?: string;
  userName?: string;
}

export type CloudSqlSettings = Settings<CloudSqlProperties, "instanceName">;

export const CLOUD_SQL_STORAGE_LIMITS = [10, 1000] as const;

const NAME_MAX = 80;
const defaults = { engineVersion: "17", tier: "db-f1-micro", storageGb: 10, databaseName: "app", userName: "app_user" } as const satisfies Omit<CloudSqlSettings, "instanceName">;

export const cloudSqlSettings = (p?: CloudSqlProperties): CloudSqlSettings => ({ ...defaults, ...overridesOf(p) });

const sqlName = pattern(/^[A-Za-z][A-Za-z0-9_]{0,62}$/, "Up to 63 letters, numbers or underscores, starting with a letter.");

export const cloudSqlBlock = defineGoogleBlock<CloudSqlProperties, CloudSqlSettings>()({
  kind: "cloudSql",
  provider: "gcp",
  spec: {
    label: "Cloud SQL",
    tech: "PostgreSQL",
    terraformType: "google_sql_database_instance",
    description: "Managed PostgreSQL. Its password is generated and kept in Secret Manager.",
    category: "data",
  },
  defaults,
  settings: cloudSqlSettings,
  nameField: "instanceName",
  derivedName: { max: NAME_MAX },
  fields: {
    instanceName: derivedGoogleName("the instance"),
    engineVersion: { type: "enum", hint: "PostgreSQL version.", values: CLOUD_SQL_VERSIONS, default: defaults.engineVersion },
    tier: { type: "enum", hint: "Machine type of the instance.", values: CLOUD_SQL_TIERS, default: defaults.tier },
    storageGb: { type: "integer", hint: "Disk size in GB.", range: CLOUD_SQL_STORAGE_LIMITS, default: defaults.storageGb },
    databaseName: { type: "string", hint: "Database created in the instance.", default: defaults.databaseName },
    userName: { type: "string", hint: "User the code connects with. Not postgres.", default: defaults.userName },
  },
  parse: (i) =>
    compact<CloudSqlProperties>({
      kind: "cloudSql",
      instanceName: text(i, "instanceName"),
      engineVersion: choice(i, "engineVersion", CLOUD_SQL_VERSIONS),
      tier: choice(i, "tier", CLOUD_SQL_TIERS),
      storageGb: number(i, "storageGb"),
      databaseName: text(i, "databaseName"),
      userName: text(i, "userName"),
    }),
  validate: (p, errors) => {
    checkName(errors, "instanceName", p.instanceName, lowerHyphenName(NAME_MAX));
    if (p.engineVersion !== undefined && !CLOUD_SQL_VERSIONS.includes(p.engineVersion)) errors.engineVersion = "Unsupported version.";
    if (p.tier !== undefined && !CLOUD_SQL_TIERS.includes(p.tier)) errors.tier = "Unsupported machine type.";
    checkInt(errors, "storageGb", p.storageGb, CLOUD_SQL_STORAGE_LIMITS);
    checkName(errors, "databaseName", p.databaseName, sqlName);
    checkName(errors, "userName", p.userName, (v) => sqlName(v) ?? (/^(postgres$|cloudsql)/.test(v) ? "Cloud SQL reserves this name." : null));
  },
  handoff: "config",
  wiring: { targets: {} },
});
