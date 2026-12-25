import type { NamedNode, Topology } from "../../../features/terraform/domain/model.js";
import { incoming, outgoing, settings } from "../../../features/terraform/domain/topology.js";
import { accountText, arnOf, physical, SAMPLE_ACCOUNT, title as plainTitle, type Place } from "../../../features/handoff/domain/context.js";
import { bullet, code, connectionEffect, fence, header, identity, sections, statusLine, title, todo, type DocInput } from "../../../features/handoff/domain/doc-kit.js";
import { SAMPLE_EPOCH_MS, sampleMessage } from "../../../features/handoff/domain/events.js";
import type { HandoffBehavior } from "../../model.js";
import { sampleBusEvent } from "../eventbridge/handoff.js";
import { queueVisibilityTimeout } from "./terraform.js";

export const queueUrl = (n: NamedNode, place: Place, account = accountText(place)): string =>
  `https://sqs.${place.region}.amazonaws.com/${account}/${physical(n, place)}`;

export function dlqName(queue: NamedNode, place: Place): string {
  const name = physical(queue, place);
  return settings.sqs(queue).fifo ? `${name.replace(/\.fifo$/, "")}-dlq.fifo` : `${name}-dlq`;
}

function sqsDoc(input: DocInput): string {
  const { t, n, place } = input;
  const s = settings.sqs(n);
  const visibility = queueVisibilityTimeout(t, n);
  const consumers = outgoing(t, n, "consumeQueue");
  const senders = incoming(t, n);
  const longest = Math.max(0, ...consumers.map((c) => settings.lambda(c.to).timeoutSeconds));
  return sections(
    header(input, "Cola de mensajes que desacopla a quien produce de quien consume."),
    [
      identity(input, [
        bullet("URL", code(queueUrl(n, place))),
        bullet("FIFO", s.fifo ? "sí, con orden por grupo y sin duplicados en 5 minutos" : "no, estándar"),
        bullet("Retención", `${s.messageRetentionSeconds} s`),
        bullet("Visibilidad", `${visibility} s`),
        bullet("Cola de fallidos", s.deadLetterQueue ? `${code(dlqName(n, place))}, tras ${s.maxReceiveCount} intentos` : "ninguna"),
      ]),
      statusLine(input, "config"),
    ].join("\n"),
    "## Quién envía",
    senders.length
      ? senders.map((c) => `- ${connectionEffect(c)}${c.kind === "snsSubscription" ? " El cuerpo llega crudo, igual a lo publicado." : c.kind === "eventTarget" ? " El cuerpo es el evento completo de EventBridge en JSON." : ""}`).join("\n")
      : "Nadie envía mensajes todavía en el diagrama.",
    "## Quién consume",
    consumers.length
      ? consumers.map((c) => `- ${title(c.to)}, en lotes de hasta ${s.batchSize} mensajes${s.batchWindowSeconds ? ` con ventana de ${s.batchWindowSeconds} s` : ""} y respuesta de fallas parciales. Su documento explica el contrato.`).join("\n")
      : "Nadie consume la cola, así que los mensajes se acumulan hasta vencer.",
    "## Lote, reintentos y cola de fallidos",
    [
      `- Un mensaje recibido queda invisible ${visibility} s. Si el consumidor no lo borra en ese tiempo, vuelve a la cola.`,
      consumers.length
        ? `- La visibilidad es ${visibility >= longest * 6 ? "al menos" : "menos de"} 6 veces el timeout más largo de sus consumidores (${longest} s)${visibility >= longest * 6 ? ", como recomienda AWS" : ". Súbela para evitar entregas duplicadas"}.`
        : "",
      s.deadLetterQueue
        ? `- Tras ${s.maxReceiveCount} recepciones sin éxito el mensaje pasa a ${code(dlqName(n, place))}, que lo guarda 14 días.`
        : "- Sin cola de fallidos un mensaje que siempre falla se reintenta hasta vencer. Actívala en las propiedades del bloque.",
      "- Las propiedades del bloque ajustan tamaño de lote, ventana, intentos y la cola de fallidos.",
    ]
      .filter(Boolean)
      .join("\n"),
    "### Enviar un mensaje de prueba",
    fence(
      "bash",
      `aws sqs send-message --queue-url ${queueUrl(n, place)} --message-body '${JSON.stringify(sampleMessage())}'${s.fifo ? " --message-group-id grupo-1 --message-deduplication-id prueba-1" : ""} --region ${place.region}`,
    ),
    s.deadLetterQueue && "### Revisar y reprocesar los fallidos",
    s.deadLetterQueue &&
      fence(
        "bash",
        [
          `aws sqs receive-message --queue-url ${queueUrl(n, place).replace(physical(n, place), dlqName(n, place))} --max-number-of-messages 10 --region ${place.region}`,
          `aws sqs start-message-move-task --source-arn ${arnOf(n, place).replace(physical(n, place), dlqName(n, place))} --region ${place.region}`,
        ].join("\n"),
      ),
    "## Pendientes por decidir",
    [
      todo(`Confirmar el tamaño de lote (${s.batchSize}) y la ventana (${s.batchWindowSeconds} s)`),
      todo(`Confirmar los intentos antes de la cola de fallidos (${s.maxReceiveCount})`, s.deadLetterQueue),
      todo("Definir una alarma sobre los mensajes en la cola de fallidos y sobre la edad del mensaje más antiguo"),
      todo("Decidir la concurrencia máxima del consumidor si protege a una base o API lenta"),
    ].join("\n"),
  );
}

function sqsBody(t: Topology, queue: NamedNode, place: Place): string {
  const feeder = incoming(t, queue).find((c) => c.kind === "eventTarget");
  return JSON.stringify(feeder ? sampleBusEvent(feeder.from, place) : sampleMessage());
}

function sqsRecord(t: Topology, queue: NamedNode, place: Place, n: number): Record<string, unknown> {
  const fifo = settings.sqs(queue).fifo;
  return {
    messageId: `059f36b4-87a3-44ab-83d2-66197534567${n}`,
    receiptHandle: `AQEBwJnKyrHigUMZj6rYigCgxlaS3SLy0a${n}...`,
    body: sqsBody(t, queue, place),
    attributes: {
      ApproximateReceiveCount: "1",
      SentTimestamp: SAMPLE_EPOCH_MS,
      SenderId: "AIDAIENQZJOLO23YVJ4VO",
      ApproximateFirstReceiveTimestamp: SAMPLE_EPOCH_MS,
      ...(fifo ? { MessageGroupId: "grupo-1", MessageDeduplicationId: `dedup-${n}`, SequenceNumber: `1886940000000000000${n}` } : {}),
    },
    messageAttributes: {},
    md5OfBody: "e4e68fb7bd0e697a0ae8f1bb342846b3",
    eventSource: "aws:sqs",
    eventSourceARN: arnOf(queue, place, SAMPLE_ACCOUNT),
    awsRegion: place.region,
  };
}

export const sqsHandoff: HandoffBehavior = {
  doc: sqsDoc,
  summary: (_t, n) =>
    `Lotes de ${settings.sqs(n).batchSize}, ${settings.sqs(n).deadLetterQueue ? `cola de fallidos tras ${settings.sqs(n).maxReceiveCount} intentos` : "sin cola de fallidos"}.`,
  buildRank: 5,
  arn: (name, place, account) => `arn:aws:sqs:${place.region}:${account}:${name}`,
  env: {
    QUEUE_URL: (to, place) => ({ meaning: `URL de la cola ${plainTitle(to)}, para SendMessage`, example: queueUrl(to, place, SAMPLE_ACCOUNT) }),
  },
  sdk: {
    node: (env) => [
      'import { SQSClient, SendMessageCommand } from "@aws-sdk/client-sqs";',
      `await new SQSClient({}).send(new SendMessageCommand({ QueueUrl: ${env("QUEUE_URL")}, MessageBody: JSON.stringify({ id: "1" }) }));`,
    ],
    python: (env) => ["import boto3", `boto3.client("sqs").send_message(QueueUrl=${env("QUEUE_URL")}, MessageBody=json.dumps({"id": "1"}))`],
  },
  sampleEvent: (t, trigger, place) => ({ Records: [sqsRecord(t, trigger.from, place, 1), sqsRecord(t, trigger.from, place, 2)] }),
  connections: {
    consumeQueue: { effect: (c) => `${title(c.to)} consume en lotes los mensajes de ${title(c.from)}.`, trigger: () => "sqs" },
  },
};
