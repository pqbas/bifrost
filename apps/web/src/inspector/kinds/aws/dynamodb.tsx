import type { ReactElement } from "react";
import { BILLING_MODES, DEFAULTS, DEFAULT_SORT_KEY, type BillingMode, type DynamodbProperties, type KeyType, type PropertyErrors } from "@bifrost/shared";
import { Row, Section, SegmentedField, SelectField, SwitchField, TextField, intText, optionalInt, optionalText, useBlockForm, type Built } from "../../fields";
import { derivedName, type FormProps } from "../context";
import { awsCustomInspector } from "./contract";

const KEY_TYPE_OPTIONS: ReadonlyArray<{ value: KeyType; label: string }> = [
  { value: "S", label: "String (S)" },
  { value: "N", label: "Number (N)" },
  { value: "B", label: "Binary (B)" },
];

const BILLING_LABELS: Record<BillingMode, string> = { PAY_PER_REQUEST: "On demand", PROVISIONED: "Provisioned" };

interface DynamodbDraft {
  tableName: string;
  partitionName: string;
  partitionType: KeyType;
  useSortKey: boolean;
  sortName: string;
  sortType: KeyType;
  billingMode: BillingMode;
  readCapacity: string;
  writeCapacity: string;
}

function buildDynamodb(d: DynamodbDraft): Built<DynamodbProperties> {
  const errors: PropertyErrors = {};
  const properties: DynamodbProperties = { kind: "dynamodb" };
  const tableName = optionalText(d.tableName);
  if (tableName !== undefined) properties.tableName = tableName;
  const partition = { name: optionalText(d.partitionName) ?? DEFAULTS.dynamodb.partitionKey.name, type: d.partitionType };
  if (partition.name !== DEFAULTS.dynamodb.partitionKey.name || partition.type !== DEFAULTS.dynamodb.partitionKey.type)
    properties.partitionKey = partition;
  if (d.useSortKey) properties.sortKey = { name: d.sortName.trim(), type: d.sortType };
  if (d.billingMode !== DEFAULTS.dynamodb.billingMode) {
    properties.billingMode = d.billingMode;
    const read = optionalInt(d.readCapacity, "readCapacity", errors);
    if (read !== undefined) properties.readCapacity = read;
    const write = optionalInt(d.writeCapacity, "writeCapacity", errors);
    if (write !== undefined) properties.writeCapacity = write;
  }
  return { properties, errors };
}

function DynamodbForm({ properties: p, context, onCommit }: FormProps<DynamodbProperties>): ReactElement {
  const { draft, update, errors } = useBlockForm<DynamodbDraft, DynamodbProperties>(
    () => ({
      tableName: p?.tableName ?? "",
      partitionName: p?.partitionKey?.name ?? "",
      partitionType: p?.partitionKey?.type ?? DEFAULTS.dynamodb.partitionKey.type,
      useSortKey: !!p?.sortKey,
      sortName: p?.sortKey?.name ?? "",
      sortType: p?.sortKey?.type ?? DEFAULT_SORT_KEY.type,
      billingMode: p?.billingMode ?? DEFAULTS.dynamodb.billingMode,
      readCapacity: intText(p?.readCapacity),
      writeCapacity: intText(p?.writeCapacity),
    }),
    buildDynamodb,
    onCommit,
  );

  return (
    <>
      <Section title="Table">
        <TextField
          label="Table name"
          value={draft.tableName}
          placeholder={derivedName({ kind: "dynamodb" }, context)}
          error={errors.tableName}
          mono
          testId="prop-tableName"
          onChange={(tableName) => update({ tableName })}
        />
      </Section>
      <Section title="Keys">
        <Row>
          <TextField
            label="Partition key"
            value={draft.partitionName}
            placeholder={DEFAULTS.dynamodb.partitionKey.name}
            error={errors["partitionKey.name"]}
            mono
          testId="prop-partitionKey-name"
            onChange={(partitionName) => update({ partitionName })}
          />
          <SelectField
            label="Type"
            value={draft.partitionType}
            options={KEY_TYPE_OPTIONS}
            testId="prop-partitionKey-type"
            onChange={(partitionType) => update({ partitionType })}
          />
        </Row>
        <SwitchField
          label="Sort key"
          checked={draft.useSortKey}
          testId="prop-sortKey-toggle"
          onChange={(useSortKey) => update({ useSortKey, sortName: draft.sortName || DEFAULT_SORT_KEY.name })}
        />
        {draft.useSortKey && (
          <Row>
            <TextField
              label="Name"
              value={draft.sortName}
              error={errors["sortKey.name"]}
              mono
          testId="prop-sortKey-name"
              onChange={(sortName) => update({ sortName })}
            />
            <SelectField
              label="Type"
              value={draft.sortType}
              options={KEY_TYPE_OPTIONS}
              testId="prop-sortKey-type"
              onChange={(sortType) => update({ sortType })}
            />
          </Row>
        )}
      </Section>
      <Section title="Capacity">
        <SegmentedField
          label="Billing"
          value={draft.billingMode}
          options={BILLING_MODES.map((value) => ({ value, label: BILLING_LABELS[value] }))}
          testId="prop-billingMode"
          onChange={(billingMode) => update({ billingMode })}
        />
        {draft.billingMode === "PROVISIONED" && (
          <Row>
            <TextField
              label="Read"
              value={draft.readCapacity}
              placeholder={String(DEFAULTS.dynamodb.readCapacity)}
              suffix="RCU"
              numeric
              error={errors.readCapacity}
              testId="prop-readCapacity"
              onChange={(readCapacity) => update({ readCapacity })}
            />
            <TextField
              label="Write"
              value={draft.writeCapacity}
              placeholder={String(DEFAULTS.dynamodb.writeCapacity)}
              suffix="WCU"
              numeric
              error={errors.writeCapacity}
              testId="prop-writeCapacity"
              onChange={(writeCapacity) => update({ writeCapacity })}
            />
          </Row>
        )}
      </Section>
    </>
  );
}

export const dynamodbInspector = awsCustomInspector("dynamodb", DynamodbForm);
