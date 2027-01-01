import type { ReactElement } from "react";
import { DEFAULTS, FIFO_SUFFIX, defaultVisibilityTimeout, type PropertyErrors, type SqsProperties } from "@bifrost/shared";
import { Row, Section, SwitchField, TextField, intText, optionalInt, optionalText, useBlockForm, type Built } from "../../fields";
import { derivedName, humanDuration, type FormProps } from "../context";
import { awsCustomInspector } from "./contract";

interface SqsDraft {
  queueName: string;
  fifo: boolean;
  visibilityTimeoutSeconds: string;
  messageRetentionSeconds: string;
  deadLetterQueue: boolean;
  maxReceiveCount: string;
  batchSize: string;
  batchWindowSeconds: string;
}

function buildSqs(d: SqsDraft): Built<SqsProperties> {
  const errors: PropertyErrors = {};
  const properties: SqsProperties = { kind: "sqs" };
  const queueName = optionalText(d.queueName);
  if (queueName !== undefined) properties.queueName = queueName;
  if (d.fifo) properties.fifo = true;
  const visibility = optionalInt(d.visibilityTimeoutSeconds, "visibilityTimeoutSeconds", errors);
  if (visibility !== undefined) properties.visibilityTimeoutSeconds = visibility;
  const retention = optionalInt(d.messageRetentionSeconds, "messageRetentionSeconds", errors);
  if (retention !== undefined) properties.messageRetentionSeconds = retention;
  if (!d.deadLetterQueue) properties.deadLetterQueue = false;
  const receives = optionalInt(d.maxReceiveCount, "maxReceiveCount", errors);
  if (receives !== undefined) properties.maxReceiveCount = receives;
  const batch = optionalInt(d.batchSize, "batchSize", errors);
  if (batch !== undefined) properties.batchSize = batch;
  const window = optionalInt(d.batchWindowSeconds, "batchWindowSeconds", errors);
  if (window !== undefined) properties.batchWindowSeconds = window;
  return { properties, errors };
}

function withFifoSuffix(name: string, fifo: boolean): string {
  const trimmed = name.trim();
  if (!trimmed) return name;
  const base = trimmed.endsWith(FIFO_SUFFIX) ? trimmed.slice(0, -FIFO_SUFFIX.length) : trimmed;
  return fifo ? `${base}${FIFO_SUFFIX}` : base;
}

function SqsForm({ properties: p, context, onCommit }: FormProps<SqsProperties>): ReactElement {
  const { draft, update, errors } = useBlockForm<SqsDraft, SqsProperties>(
    () => ({
      queueName: p?.queueName ?? "",
      fifo: p?.fifo ?? DEFAULTS.sqs.fifo,
      visibilityTimeoutSeconds: intText(p?.visibilityTimeoutSeconds),
      messageRetentionSeconds: intText(p?.messageRetentionSeconds),
      deadLetterQueue: p?.deadLetterQueue ?? DEFAULTS.sqs.deadLetterQueue,
      maxReceiveCount: intText(p?.maxReceiveCount),
      batchSize: intText(p?.batchSize),
      batchWindowSeconds: intText(p?.batchWindowSeconds),
    }),
    buildSqs,
    onCommit,
  );
  const visibilityDefault = defaultVisibilityTimeout(context.consumerTimeouts);
  const retention = Number(draft.messageRetentionSeconds.trim() || DEFAULTS.sqs.messageRetentionSeconds);

  return (
    <Section title="Queue">
      <TextField
        label="Queue name"
        value={draft.queueName}
        placeholder={derivedName({ kind: "sqs", fifo: draft.fifo }, context)}
        error={errors.queueName}
        mono
          testId="prop-queueName"
        onChange={(queueName) => update({ queueName })}
      />
      <SwitchField
        label="FIFO queue"
        checked={draft.fifo}
        testId="prop-fifo"
        onChange={(fifo) => update({ fifo, queueName: withFifoSuffix(draft.queueName, fifo) })}
      />
      <Row>
        <TextField
          label="Visibility"
          value={draft.visibilityTimeoutSeconds}
          placeholder={String(visibilityDefault)}
          suffix="s"
          numeric
          error={errors.visibilityTimeoutSeconds}
          testId="prop-visibilityTimeoutSeconds"
          onChange={(visibilityTimeoutSeconds) => update({ visibilityTimeoutSeconds })}
        />
        <TextField
          label="Retention"
          value={draft.messageRetentionSeconds}
          placeholder={String(DEFAULTS.sqs.messageRetentionSeconds)}
          suffix="s"
          numeric
          hint={Number.isInteger(retention) ? humanDuration(retention) : undefined}
          error={errors.messageRetentionSeconds}
          testId="prop-messageRetentionSeconds"
          onChange={(messageRetentionSeconds) => update({ messageRetentionSeconds })}
        />
      </Row>
      <SwitchField
        label="Dead-letter queue"
        checked={draft.deadLetterQueue}
        testId="prop-deadLetterQueue"
        onChange={(deadLetterQueue) => update({ deadLetterQueue })}
      />
      {draft.deadLetterQueue && (
        <TextField
          label="Receives before dead-letter"
          value={draft.maxReceiveCount}
          placeholder={String(DEFAULTS.sqs.maxReceiveCount)}
          numeric
          error={errors.maxReceiveCount}
          testId="prop-maxReceiveCount"
          onChange={(maxReceiveCount) => update({ maxReceiveCount })}
        />
      )}
      <Row>
        <TextField
          label="Batch size"
          value={draft.batchSize}
          placeholder={String(DEFAULTS.sqs.batchSize)}
          numeric
          error={errors.batchSize}
          testId="prop-batchSize"
          onChange={(batchSize) => update({ batchSize })}
        />
        <TextField
          label="Batch window"
          value={draft.batchWindowSeconds}
          placeholder={String(DEFAULTS.sqs.batchWindowSeconds)}
          suffix="s"
          numeric
          error={errors.batchWindowSeconds}
          testId="prop-batchWindowSeconds"
          onChange={(batchWindowSeconds) => update({ batchWindowSeconds })}
        />
      </Row>
    </Section>
  );
}

export const sqsInspector = awsCustomInspector("sqs", SqsForm);
