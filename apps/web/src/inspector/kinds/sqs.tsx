import type { ReactElement } from "react";
import { DEFAULTS, FIFO_SUFFIX, SQS_FIFO_MAX_BATCH, SQS_LIMITS, defaultVisibilityTimeout, type PropertyErrors, type SqsProperties } from "@bifrost/shared";
import { Row, Section, SwitchField, TextField, intText, optionalInt, optionalText, useBlockForm, type Built } from "../fields";
import { derivedName, humanDuration, type FormProps } from "./context";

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

export function SqsForm({ properties: p, context, onCommit }: FormProps<SqsProperties>): ReactElement {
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
    <Section title="Cola">
      <TextField
        label="Nombre de la cola"
        value={draft.queueName}
        placeholder={derivedName({ kind: "sqs", fifo: draft.fifo }, context)}
        error={errors.queueName}
        mono
          testId="prop-queueName"
        onChange={(queueName) => update({ queueName })}
      />
      <SwitchField
        label="Cola FIFO"
        checked={draft.fifo}
        testId="prop-fifo"
        onChange={(fifo) => update({ fifo, queueName: withFifoSuffix(draft.queueName, fifo) })}
      />
      <Row>
        <TextField
          label="Visibilidad"
          value={draft.visibilityTimeoutSeconds}
          placeholder={String(visibilityDefault)}
          suffix="s"
          numeric
          hint={context.consumerTimeouts.length ? "6 × timeout del consumidor" : `${SQS_LIMITS.visibilityTimeoutSeconds[0]} a ${SQS_LIMITS.visibilityTimeoutSeconds[1]}`}
          error={errors.visibilityTimeoutSeconds}
          testId="prop-visibilityTimeoutSeconds"
          onChange={(visibilityTimeoutSeconds) => update({ visibilityTimeoutSeconds })}
        />
        <TextField
          label="Retención"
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
        label="Cola de mensajes fallidos"
        checked={draft.deadLetterQueue}
        testId="prop-deadLetterQueue"
        onChange={(deadLetterQueue) => update({ deadLetterQueue })}
      />
      {draft.deadLetterQueue && (
        <TextField
          label="Intentos antes de pasar a fallidos"
          value={draft.maxReceiveCount}
          placeholder={String(DEFAULTS.sqs.maxReceiveCount)}
          numeric
          hint={`${SQS_LIMITS.maxReceiveCount[0]} a ${SQS_LIMITS.maxReceiveCount[1]}`}
          error={errors.maxReceiveCount}
          testId="prop-maxReceiveCount"
          onChange={(maxReceiveCount) => update({ maxReceiveCount })}
        />
      )}
      <Row>
        <TextField
          label="Mensajes por lote"
          value={draft.batchSize}
          placeholder={String(DEFAULTS.sqs.batchSize)}
          numeric
          hint={draft.fifo ? `FIFO, hasta ${SQS_FIFO_MAX_BATCH}` : "Para la Lambda que consume"}
          error={errors.batchSize}
          testId="prop-batchSize"
          onChange={(batchSize) => update({ batchSize })}
        />
        <TextField
          label="Ventana del lote"
          value={draft.batchWindowSeconds}
          placeholder={String(DEFAULTS.sqs.batchWindowSeconds)}
          suffix="s"
          numeric
          hint={`${SQS_LIMITS.batchWindowSeconds[0]} a ${SQS_LIMITS.batchWindowSeconds[1]}`}
          error={errors.batchWindowSeconds}
          testId="prop-batchWindowSeconds"
          onChange={(batchWindowSeconds) => update({ batchWindowSeconds })}
        />
      </Row>
    </Section>
  );
}
