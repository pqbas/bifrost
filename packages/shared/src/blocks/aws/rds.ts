import { checkInt, checkName, choice, compact, lowerHyphenName, number, overridesOf, pattern, text } from "../fields.js";
import { derivedName } from "./fields.js";
import { defineAwsBlock } from "./contract.js";
import type { Settings } from "../kind.js";
import { receiverOnlyReason } from "./receivers.js";

export const RDS_ENGINE_VERSIONS = ["17", "16", "15"] as const;
export type RdsEngineVersion = (typeof RDS_ENGINE_VERSIONS)[number];
export const RDS_INSTANCE_CLASSES = ["db.t4g.micro", "db.t4g.small", "db.t3.micro", "db.t3.small"] as const;
export type RdsInstanceClass = (typeof RDS_INSTANCE_CLASSES)[number];

export interface RdsProperties {
  kind: "rds";
  instanceIdentifier?: string;
  engineVersion?: RdsEngineVersion;
  instanceClass?: RdsInstanceClass;
  allocatedStorageGb?: number;
  databaseName?: string;
  masterUsername?: string;
}

export type RdsSettings = Settings<RdsProperties, "instanceIdentifier">;

export const RDS_STORAGE_LIMITS = [20, 1000] as const;

const defaults = { engineVersion: "17", instanceClass: "db.t4g.micro", allocatedStorageGb: 20, databaseName: "app", masterUsername: "app_admin" } as const satisfies Omit<
  RdsSettings,
  "instanceIdentifier"
>;

export const rdsSettings = (p?: RdsProperties): RdsSettings => ({ ...defaults, ...overridesOf(p) });

const label = "RDS";

export const rdsBlock = defineAwsBlock<RdsProperties, RdsSettings>()({
  kind: "rds",
  provider: "aws",
  spec: {
    label,
    tech: "PostgreSQL",
    terraformType: "aws_db_instance",
    description: "Managed PostgreSQL with the master password kept in Secrets Manager.",
    category: "data",
  },
  defaults,
  settings: rdsSettings,
  nameField: "instanceIdentifier",
  fields: {
    instanceIdentifier: derivedName("the database"),
    engineVersion: { type: "enum", hint: "PostgreSQL version.", values: RDS_ENGINE_VERSIONS, default: defaults.engineVersion },
    instanceClass: { type: "enum", hint: "Instance class.", values: RDS_INSTANCE_CLASSES, default: defaults.instanceClass },
    allocatedStorageGb: { type: "integer", hint: "Storage in GB.", range: RDS_STORAGE_LIMITS, default: defaults.allocatedStorageGb },
    databaseName: { type: "string", hint: "Name of the initial database.", default: defaults.databaseName },
    masterUsername: { type: "string", hint: "Admin username (not admin, postgres or rdsadmin).", default: defaults.masterUsername },
  },
  parse: (i) =>
    compact<RdsProperties>({
      kind: "rds",
      instanceIdentifier: text(i, "instanceIdentifier"),
      engineVersion: choice(i, "engineVersion", RDS_ENGINE_VERSIONS),
      instanceClass: choice(i, "instanceClass", RDS_INSTANCE_CLASSES),
      allocatedStorageGb: number(i, "allocatedStorageGb"),
      databaseName: text(i, "databaseName"),
      masterUsername: text(i, "masterUsername"),
    }),
  validate: (p, errors) => {
    checkName(errors, "instanceIdentifier", p.instanceIdentifier, lowerHyphenName(63));
    if (p.engineVersion !== undefined && !RDS_ENGINE_VERSIONS.includes(p.engineVersion)) errors.engineVersion = "Unsupported version.";
    if (p.instanceClass !== undefined && !RDS_INSTANCE_CLASSES.includes(p.instanceClass)) errors.instanceClass = "Unsupported class.";
    checkInt(errors, "allocatedStorageGb", p.allocatedStorageGb, RDS_STORAGE_LIMITS);
    checkName(errors, "databaseName", p.databaseName, pattern(/^[A-Za-z][A-Za-z0-9_]{0,62}$/, "Up to 63 characters. Start with a letter and use letters, numbers or underscores."));
    checkName(errors, "masterUsername", p.masterUsername, (v) => {
      if (!/^[A-Za-z][A-Za-z0-9_]{0,62}$/.test(v)) return "Up to 63 characters. Start with a letter and use letters, numbers or underscores.";
      return ["rdsadmin", "admin", "postgres"].includes(v.toLowerCase()) ? "RDS reserves this name." : null;
    });
  },
  handoff: "config",
  wiring: { targets: {}, sendReason: receiverOnlyReason(label) },
});
