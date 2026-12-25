import { KEY_TYPES, type KeyAttribute } from "../common.js";
import { checkInt, checkName, choice, compact, derivedName, keyAttribute, number, overridesOf, text } from "../fields.js";
import { defineBlock, type PropertyErrors, type Settings } from "../kind.js";

export const BILLING_MODES = ["PAY_PER_REQUEST", "PROVISIONED"] as const;
export type BillingMode = (typeof BILLING_MODES)[number];

export interface DynamodbProperties {
  kind: "dynamodb";
  tableName?: string;
  partitionKey?: KeyAttribute;
  sortKey?: KeyAttribute;
  billingMode?: BillingMode;
  readCapacity?: number;
  writeCapacity?: number;
}

export type DynamodbSettings = Settings<DynamodbProperties, "tableName" | "sortKey">;

export const DYNAMODB_CAPACITY_LIMITS = [1, 40000] as const;

const defaults = { partitionKey: { name: "pk", type: "S" }, billingMode: "PAY_PER_REQUEST", readCapacity: 5, writeCapacity: 5 } as const satisfies Omit<
  DynamodbSettings,
  "tableName" | "sortKey"
>;

export const DEFAULT_SORT_KEY: KeyAttribute = { name: "sk", type: "S" };

export function dynamodbSettings(p?: DynamodbProperties): DynamodbSettings {
  return { ...defaults, partitionKey: { ...defaults.partitionKey }, ...overridesOf(p) };
}

function checkKey(errors: PropertyErrors, field: string, key: KeyAttribute | undefined): void {
  if (!key) return;
  if (!key.name.trim()) errors[`${field}.name`] = "Falta el nombre.";
  else if (key.name.length > 255) errors[`${field}.name`] = "Hasta 255 caracteres.";
  if (!KEY_TYPES.includes(key.type)) errors[`${field}.type`] = "Tipo no soportado.";
}

export const dynamodbBlock = defineBlock<DynamodbProperties, DynamodbSettings>()({
  kind: "dynamodb",
  provider: "aws",
  spec: {
    label: "DynamoDB",
    tech: "table",
    terraformType: "aws_dynamodb_table",
    description: "Key-value / document table.",
    category: "data",
  },
  defaults,
  settings: dynamodbSettings,
  nameField: "tableName",
  fields: {
    tableName: derivedName("la tabla"),
    partitionKey: { type: "keyAttribute", hint: `Clave de partición {name, type}, type en ${KEY_TYPES.join(", ")}.`, default: defaults.partitionKey },
    sortKey: { type: "keyAttribute", hint: `Clave de ordenamiento opcional {name, type}, por ejemplo ${JSON.stringify(DEFAULT_SORT_KEY)}.` },
    billingMode: { type: "enum", hint: "Modo de cobro.", values: BILLING_MODES, default: defaults.billingMode },
    readCapacity: { type: "integer", hint: "Capacidad de lectura, solo con PROVISIONED.", range: DYNAMODB_CAPACITY_LIMITS, default: defaults.readCapacity },
    writeCapacity: { type: "integer", hint: "Capacidad de escritura, solo con PROVISIONED.", range: DYNAMODB_CAPACITY_LIMITS, default: defaults.writeCapacity },
  },
  parse: (i) =>
    compact<DynamodbProperties>({
      kind: "dynamodb",
      tableName: text(i, "tableName"),
      partitionKey: keyAttribute(i, "partitionKey"),
      sortKey: keyAttribute(i, "sortKey"),
      billingMode: choice(i, "billingMode", BILLING_MODES),
      readCapacity: number(i, "readCapacity"),
      writeCapacity: number(i, "writeCapacity"),
    }),
  validate: (p, errors) => {
    checkName(errors, "tableName", p.tableName, (v) =>
      /^[A-Za-z0-9_.-]{3,255}$/.test(v) ? null : "Entre 3 y 255 caracteres, solo letras, números, puntos, guiones y guiones bajos.",
    );
    checkKey(errors, "partitionKey", p.partitionKey);
    checkKey(errors, "sortKey", p.sortKey);
    const partition = p.partitionKey?.name ?? defaults.partitionKey.name;
    if (p.sortKey && p.sortKey.name === partition && !errors["sortKey.name"]) errors["sortKey.name"] = "Debe ser distinta de la clave de partición.";
    if (p.billingMode !== undefined && !BILLING_MODES.includes(p.billingMode)) errors.billingMode = "Modo no soportado.";
    checkInt(errors, "readCapacity", p.readCapacity, DYNAMODB_CAPACITY_LIMITS);
    checkInt(errors, "writeCapacity", p.writeCapacity, DYNAMODB_CAPACITY_LIMITS);
  },
  handoff: "config",
  wiring: { accessTarget: true, sendReason: "DynamoDB no llama a otros servicios (DynamoDB Streams todavía no está soportado)." },
});
