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
    header(input, "Message queue that decouples producers from consumers."),
    [
      identity(input, [
        bullet("URL", code(queueUrl(n, place))),
        bullet("FIFO", s.fifo ? "yes, ordered per group and no duplicates within 5 minutes" : "no, standard"),
        bullet("Retention", `${s.messageRetentionSeconds} s`),
        bullet("Visibility", `${visibility} s`),
        bullet("Dead-letter queue", s.deadLetterQueue ? `${code(dlqName(n, place))}, after ${s.maxReceiveCount} attempts` : "none"),
      ]),
      statusLine(input, "config"),
    ].join("\n"),
    "## Who sends",
    senders.length
      ? senders.map((c) => `- ${connectionEffect(c)}${c.kind === "snsSubscription" ? " The body arrives raw, exactly as published." : c.kind === "eventTarget" ? " The body is the full EventBridge event as JSON." : ""}`).join("\n")
      : "Nothing in the diagram sends messages yet.",
    "## Who consumes",
    consumers.length
      ? consumers.map((c) => `- ${title(c.to)}, in batches of up to ${s.batchSize} messages${s.batchWindowSeconds ? ` with a ${s.batchWindowSeconds} s window` : ""} and partial failure responses. Its document explains the contract.`).join("\n")
      : "Nothing consumes the queue, so messages pile up until they expire.",
    "## Batching, retries and dead-letter queue",
    [
      `- A received message stays invisible for ${visibility} s. If the consumer does not delete it in that time, it goes back to the queue.`,
      consumers.length
        ? `- The visibility is ${visibility >= longest * 6 ? "at least" : "less than"} 6 times the longest timeout of its consumers (${longest} s)${visibility >= longest * 6 ? ", as AWS recommends" : ". Raise it to avoid duplicate deliveries"}.`
        : "",
      s.deadLetterQueue
        ? `- After ${s.maxReceiveCount} failed receives the message moves to ${code(dlqName(n, place))}, which keeps it for 14 days.`
        : "- Without a dead-letter queue, a message that always fails is retried until it expires. Turn it on in the block properties.",
      "- The block properties set the batch size, window, attempts and dead-letter queue.",
    ]
      .filter(Boolean)
      .join("\n"),
    "### Send a test message",
    fence(
      "bash",
      `aws sqs send-message --queue-url ${queueUrl(n, place)} --message-body '${JSON.stringify(sampleMessage())}'${s.fifo ? " --message-group-id group-1 --message-deduplication-id test-1" : ""} --region ${place.region}`,
    ),
    s.deadLetterQueue && "### Inspect and redrive failed messages",
    s.deadLetterQueue &&
      fence(
        "bash",
        [
          `aws sqs receive-message --queue-url ${queueUrl(n, place).replace(physical(n, place), dlqName(n, place))} --max-number-of-messages 10 --region ${place.region}`,
          `aws sqs start-message-move-task --source-arn ${arnOf(n, place).replace(physical(n, place), dlqName(n, place))} --region ${place.region}`,
        ].join("\n"),
      ),
    "## Open decisions",
    [
      todo(`Confirm the batch size (${s.batchSize}) and window (${s.batchWindowSeconds} s)`),
      todo(`Confirm the attempts before the dead-letter queue (${s.maxReceiveCount})`, s.deadLetterQueue),
      todo("Add an alarm on dead-letter queue messages and on the age of the oldest message"),
      todo("Decide the consumer maximum concurrency if it protects a slow database or API"),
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
      ...(fifo ? { MessageGroupId: "group-1", MessageDeduplicationId: `dedup-${n}`, SequenceNumber: `1886940000000000000${n}` } : {}),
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
    `Batches of ${settings.sqs(n).batchSize}, ${settings.sqs(n).deadLetterQueue ? `dead-letter queue after ${settings.sqs(n).maxReceiveCount} attempts` : "no dead-letter queue"}.`,
  buildRank: 5,
  arn: (name, place, account) => `arn:aws:sqs:${place.region}:${account}:${name}`,
  env: {
    QUEUE_URL: (to, place) => ({ meaning: `URL of the queue ${plainTitle(to)}, for SendMessage`, example: queueUrl(to, place, SAMPLE_ACCOUNT) }),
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
    consumeQueue: { effect: (c) => `${title(c.to)} consumes messages from ${title(c.from)} in batches.`, trigger: () => "sqs" },
  },
};
