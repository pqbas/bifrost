import { checkInt, checkName, compact, flag, number, overridesOf, text } from "../fields.js";
import { derivedName } from "./fields.js";
import { defineAwsBlock } from "./contract.js";
import type { Settings } from "../kind.js";
import { lambdaBlock } from "./lambda.js";

export interface SqsProperties {
  kind: "sqs";
  queueName?: string;
  fifo?: boolean;
  visibilityTimeoutSeconds?: number;
  messageRetentionSeconds?: number;
  deadLetterQueue?: boolean;
  maxReceiveCount?: number;
  batchSize?: number;
  batchWindowSeconds?: number;
}

export type SqsSettings = Settings<SqsProperties, "queueName" | "visibilityTimeoutSeconds">;

export const SQS_LIMITS = {
  visibilityTimeoutSeconds: [0, 43200],
  messageRetentionSeconds: [60, 1209600],
  maxReceiveCount: [1, 1000],
  batchSize: [1, 10000],
  batchWindowSeconds: [0, 300],
} as const;
export const SQS_FIFO_MAX_BATCH = 10;
export const SQS_DLQ_RETENTION_SECONDS = 1209600;
export const FIFO_SUFFIX = ".fifo";
export const VISIBILITY_TIMEOUT_FACTOR = 6;

const defaults = { fifo: false, messageRetentionSeconds: 345600, deadLetterQueue: true, maxReceiveCount: 5, batchSize: 10, batchWindowSeconds: 0 } as const satisfies Omit<
  SqsSettings,
  "queueName" | "visibilityTimeoutSeconds"
>;

export function sqsSettings(p?: SqsProperties): SqsSettings {
  return { ...defaults, ...overridesOf(p) };
}

export function defaultVisibilityTimeout(consumerTimeouts: readonly number[]): number {
  const longest = Math.max(lambdaBlock.defaults.timeoutSeconds, ...consumerTimeouts);
  return Math.min(SQS_LIMITS.visibilityTimeoutSeconds[1], longest * VISIBILITY_TIMEOUT_FACTOR);
}

export const sqsBlock = defineAwsBlock<SqsProperties, SqsSettings>()({
  kind: "sqs",
  provider: "aws",
  spec: {
    label: "SQS",
    tech: "queue",
    terraformType: "aws_sqs_queue",
    description: "Message queue that decouples producers from consumers.",
    category: "messaging",
  },
  defaults,
  settings: sqsSettings,
  nameField: "queueName",
  physicalSuffix: (p) => (p.fifo === true ? FIFO_SUFFIX : ""),
  fields: {
    queueName: derivedName("the queue"),
    fifo: { type: "boolean", hint: "FIFO queue. A standard SNS topic can't deliver messages to it.", default: defaults.fifo },
    visibilityTimeoutSeconds: { type: "integer", hint: "If empty, 6 times the consuming Lambda's timeout.", range: SQS_LIMITS.visibilityTimeoutSeconds },
    messageRetentionSeconds: { type: "integer", hint: "Message retention in seconds.", range: SQS_LIMITS.messageRetentionSeconds, default: defaults.messageRetentionSeconds },
    deadLetterQueue: { type: "boolean", hint: "Creates a dead-letter queue.", default: defaults.deadLetterQueue },
    maxReceiveCount: { type: "integer", hint: "Attempts before moving to the DLQ.", range: SQS_LIMITS.maxReceiveCount, default: defaults.maxReceiveCount },
    batchSize: { type: "integer", hint: "Messages per batch for the Lambda (FIFO up to 10).", range: SQS_LIMITS.batchSize, default: defaults.batchSize },
    batchWindowSeconds: {
      type: "integer",
      hint: "Wait to fill the batch. Required with more than 10 messages and not allowed with FIFO.",
      range: SQS_LIMITS.batchWindowSeconds,
      default: defaults.batchWindowSeconds,
    },
  },
  parse: (i) =>
    compact<SqsProperties>({
      kind: "sqs",
      queueName: text(i, "queueName"),
      fifo: flag(i, "fifo"),
      visibilityTimeoutSeconds: number(i, "visibilityTimeoutSeconds"),
      messageRetentionSeconds: number(i, "messageRetentionSeconds"),
      deadLetterQueue: flag(i, "deadLetterQueue"),
      maxReceiveCount: number(i, "maxReceiveCount"),
      batchSize: number(i, "batchSize"),
      batchWindowSeconds: number(i, "batchWindowSeconds"),
    }),
  validate: (p, errors) => {
    checkName(errors, "queueName", p.queueName, (v) => {
      const fifo = p.fifo === true;
      if (fifo && !v.endsWith(FIFO_SUFFIX)) return "A FIFO queue name must end in .fifo.";
      if (!fifo && v.endsWith(FIFO_SUFFIX)) return "Only a FIFO queue name can end in .fifo.";
      const base = fifo ? v.slice(0, -FIFO_SUFFIX.length) : v;
      if (!/^[A-Za-z0-9_-]+$/.test(base)) return "Only letters, numbers, hyphens and underscores.";
      return v.length > 80 ? "Hasta 80 caracteres." : null;
    });
    checkInt(errors, "visibilityTimeoutSeconds", p.visibilityTimeoutSeconds, SQS_LIMITS.visibilityTimeoutSeconds);
    checkInt(errors, "messageRetentionSeconds", p.messageRetentionSeconds, SQS_LIMITS.messageRetentionSeconds);
    checkInt(errors, "maxReceiveCount", p.maxReceiveCount, SQS_LIMITS.maxReceiveCount);
    checkInt(errors, "batchSize", p.batchSize, SQS_LIMITS.batchSize);
    checkInt(errors, "batchWindowSeconds", p.batchWindowSeconds, SQS_LIMITS.batchWindowSeconds);
    const batch = p.batchSize ?? defaults.batchSize;
    const window = p.batchWindowSeconds ?? defaults.batchWindowSeconds;
    if (p.fifo === true && batch > SQS_FIFO_MAX_BATCH && !errors.batchSize) errors.batchSize = `A FIFO queue delivers up to ${SQS_FIFO_MAX_BATCH} messages per batch.`;
    else if (batch > SQS_FIFO_MAX_BATCH && window < 1 && !errors.batchSize && !errors.batchWindowSeconds)
      errors.batchWindowSeconds = `With more than ${SQS_FIFO_MAX_BATCH} messages per batch, the window must be at least 1 s.`;
    if (p.fifo === true && window > 0 && !errors.batchWindowSeconds) errors.batchWindowSeconds = "A FIFO queue doesn't allow a batch window.";
  },
  handoff: "config",
  wiring: {
    targets: { lambda: "consumeQueue" },
    sendReason: "SQS can only deliver messages to a Lambda that consumes them. Put a Lambda in between.",
    rejectIncoming: (kind, p) =>
      kind === "snsSubscription" && sqsSettings(p).fifo ? "A standard SNS topic can't deliver to a FIFO queue. Turn off FIFO on the queue." : null,
  },
});
