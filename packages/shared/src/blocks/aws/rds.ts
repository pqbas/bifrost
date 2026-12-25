import { checkInt, checkName, choice, compact, derivedName, lowerHyphenName, number, overridesOf, pattern, text } from "../fields.js";
import { defineBlock, type Settings } from "../kind.js";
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

export const rdsBlock = defineBlock<RdsProperties, RdsSettings>()({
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
    instanceIdentifier: derivedName("la base de datos"),
    engineVersion: { type: "enum", hint: "Versión de PostgreSQL.", values: RDS_ENGINE_VERSIONS, default: defaults.engineVersion },
    instanceClass: { type: "enum", hint: "Clase de instancia.", values: RDS_INSTANCE_CLASSES, default: defaults.instanceClass },
    allocatedStorageGb: { type: "integer", hint: "Almacenamiento en GB.", range: RDS_STORAGE_LIMITS, default: defaults.allocatedStorageGb },
    databaseName: { type: "string", hint: "Nombre de la base inicial.", default: defaults.databaseName },
    masterUsername: { type: "string", hint: "Usuario administrador (no admin, postgres ni rdsadmin).", default: defaults.masterUsername },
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
    if (p.engineVersion !== undefined && !RDS_ENGINE_VERSIONS.includes(p.engineVersion)) errors.engineVersion = "Versión no soportada.";
    if (p.instanceClass !== undefined && !RDS_INSTANCE_CLASSES.includes(p.instanceClass)) errors.instanceClass = "Clase no soportada.";
    checkInt(errors, "allocatedStorageGb", p.allocatedStorageGb, RDS_STORAGE_LIMITS);
    checkName(errors, "databaseName", p.databaseName, pattern(/^[A-Za-z][A-Za-z0-9_]{0,62}$/, "Hasta 63 caracteres, empieza con letra y usa letras, números o guiones bajos."));
    checkName(errors, "masterUsername", p.masterUsername, (v) => {
      if (!/^[A-Za-z][A-Za-z0-9_]{0,62}$/.test(v)) return "Hasta 63 caracteres, empieza con letra y usa letras, números o guiones bajos.";
      return ["rdsadmin", "admin", "postgres"].includes(v.toLowerCase()) ? "RDS reserva este nombre." : null;
    });
  },
  handoff: "config",
  wiring: { accessTarget: true, sendReason: receiverOnlyReason(label) },
});
