import { checkInt, checkName, compact, derivedName, flag, number, overridesOf, text } from "../fields.js";
import { defineBlock, type Settings } from "../kind.js";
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

export const sqsBlock = defineBlock<SqsProperties, SqsSettings>()({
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
    queueName: derivedName("la cola"),
    fifo: { type: "boolean", hint: "Cola FIFO. Un SNS estándar no puede entregarle mensajes.", default: defaults.fifo },
    visibilityTimeoutSeconds: { type: "integer", hint: "Si falta, 6 veces el timeout de la Lambda consumidora.", range: SQS_LIMITS.visibilityTimeoutSeconds },
    messageRetentionSeconds: { type: "integer", hint: "Retención de mensajes en segundos.", range: SQS_LIMITS.messageRetentionSeconds, default: defaults.messageRetentionSeconds },
    deadLetterQueue: { type: "boolean", hint: "Crea una cola de mensajes fallidos.", default: defaults.deadLetterQueue },
    maxReceiveCount: { type: "integer", hint: "Intentos antes de pasar a la DLQ.", range: SQS_LIMITS.maxReceiveCount, default: defaults.maxReceiveCount },
    batchSize: { type: "integer", hint: "Mensajes por lote para la Lambda (FIFO hasta 10).", range: SQS_LIMITS.batchSize, default: defaults.batchSize },
    batchWindowSeconds: {
      type: "integer",
      hint: "Espera para juntar el lote, obligatoria con más de 10 mensajes y no admitida en FIFO.",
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
      if (fifo && !v.endsWith(FIFO_SUFFIX)) return "Una cola FIFO debe terminar en .fifo.";
      if (!fifo && v.endsWith(FIFO_SUFFIX)) return "Solo una cola FIFO puede terminar en .fifo.";
      const base = fifo ? v.slice(0, -FIFO_SUFFIX.length) : v;
      if (!/^[A-Za-z0-9_-]+$/.test(base)) return "Solo letras, números, guiones y guiones bajos.";
      return v.length > 80 ? "Hasta 80 caracteres." : null;
    });
    checkInt(errors, "visibilityTimeoutSeconds", p.visibilityTimeoutSeconds, SQS_LIMITS.visibilityTimeoutSeconds);
    checkInt(errors, "messageRetentionSeconds", p.messageRetentionSeconds, SQS_LIMITS.messageRetentionSeconds);
    checkInt(errors, "maxReceiveCount", p.maxReceiveCount, SQS_LIMITS.maxReceiveCount);
    checkInt(errors, "batchSize", p.batchSize, SQS_LIMITS.batchSize);
    checkInt(errors, "batchWindowSeconds", p.batchWindowSeconds, SQS_LIMITS.batchWindowSeconds);
    const batch = p.batchSize ?? defaults.batchSize;
    const window = p.batchWindowSeconds ?? defaults.batchWindowSeconds;
    if (p.fifo === true && batch > SQS_FIFO_MAX_BATCH && !errors.batchSize) errors.batchSize = `Una cola FIFO entrega hasta ${SQS_FIFO_MAX_BATCH} mensajes por lote.`;
    else if (batch > SQS_FIFO_MAX_BATCH && window < 1 && !errors.batchSize && !errors.batchWindowSeconds)
      errors.batchWindowSeconds = `Con más de ${SQS_FIFO_MAX_BATCH} mensajes por lote la ventana debe ser de al menos 1 s.`;
    if (p.fifo === true && window > 0 && !errors.batchWindowSeconds) errors.batchWindowSeconds = "Una cola FIFO no admite ventana de espera.";
  },
  handoff: "config",
  wiring: {
    targets: { lambda: "consumeQueue" },
    accessTarget: true,
    sendReason: "SQS solo puede entregar mensajes a una Lambda que los consuma. Pon una Lambda entre ambos.",
    rejectIncoming: (kind, p) =>
      kind === "snsSubscription" && sqsSettings(p).fifo ? "Un tema SNS estándar no puede entregar a una cola FIFO. Desactiva FIFO en la cola." : null,
  },
});
