import { KEY_TYPES, type KeyAttribute } from "../common.js";
import { checkInt, checkName, choice, compact, keyAttribute, number, overridesOf, text } from "../fields.js";
import { derivedName } from "./fields.js";
import { defineAwsBlock } from "./contract.js";
import type { PropertyErrors, Settings } from "../kind.js";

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
  if (!key.name.trim()) errors[`${field}.name`] = "Name is required.";
  else if (key.name.length > 255) errors[`${field}.name`] = "Up to 255 characters.";
  if (!KEY_TYPES.includes(key.type)) errors[`${field}.type`] = "Unsupported type.";
}

export const dynamodbBlock = defineAwsBlock<DynamodbProperties, DynamodbSettings>()({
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
    tableName: derivedName("the table"),
    partitionKey: { type: "keyAttribute", hint: `Partition key {name, type}, with type in ${KEY_TYPES.join(", ")}.`, default: defaults.partitionKey },
    sortKey: { type: "keyAttribute", hint: `Optional sort key {name, type}, for example ${JSON.stringify(DEFAULT_SORT_KEY)}.` },
    billingMode: { type: "enum", hint: "Billing mode.", values: BILLING_MODES, default: defaults.billingMode },
    readCapacity: { type: "integer", hint: "Read capacity, only with PROVISIONED.", range: DYNAMODB_CAPACITY_LIMITS, default: defaults.readCapacity },
    writeCapacity: { type: "integer", hint: "Write capacity, only with PROVISIONED.", range: DYNAMODB_CAPACITY_LIMITS, default: defaults.writeCapacity },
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
      /^[A-Za-z0-9_.-]{3,255}$/.test(v) ? null : "3 to 255 characters: only letters, numbers, dots, hyphens and underscores.",
    );
    checkKey(errors, "partitionKey", p.partitionKey);
    checkKey(errors, "sortKey", p.sortKey);
    const partition = p.partitionKey?.name ?? defaults.partitionKey.name;
    if (p.sortKey && p.sortKey.name === partition && !errors["sortKey.name"]) errors["sortKey.name"] = "Must differ from the partition key.";
    if (p.billingMode !== undefined && !BILLING_MODES.includes(p.billingMode)) errors.billingMode = "Unsupported mode.";
    checkInt(errors, "readCapacity", p.readCapacity, DYNAMODB_CAPACITY_LIMITS);
    checkInt(errors, "writeCapacity", p.writeCapacity, DYNAMODB_CAPACITY_LIMITS);
  },
  handoff: "config",
  wiring: { targets: {}, sendReason: "DynamoDB doesn't call other services (DynamoDB Streams isn't supported yet)." },
});
