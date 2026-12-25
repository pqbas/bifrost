import { defaultVisibilityTimeout, FIFO_SUFFIX, physicalNameOverride, SQS_DLQ_RETENTION_SECONDS } from "@bifrost/shared";
import { attr, bool, call, list, num, obj, raw, str, strList, type Item, type Value } from "../../../features/terraform/domain/hcl.js";
import { policyDocument, servicePrincipalPolicy, statement } from "../../../features/terraform/domain/iam.js";
import type { Connection, NamedNode, Topology } from "../../../features/terraform/domain/model.js";
import { incoming, named, outgoing, ref, resource, settings } from "../../../features/terraform/domain/topology.js";
import type { ConnectionTerraform, TerraformBehavior } from "../../model.js";
import { title } from "../../../features/terraform/domain/topology.js";

export function queueVisibilityTimeout(t: Topology, queue: NamedNode): number {
  const consumers = outgoing(t, queue, "consumeQueue");
  return settings.sqs(queue).visibilityTimeoutSeconds ?? defaultVisibilityTimeout(consumers.map((c) => settings.lambda(c.to).timeoutSeconds));
}

function senderPolicy(c: Connection): Value {
  const queueArn = ref("aws_sqs_queue", c.to, "arn");
  if (c.kind === "snsSubscription")
    return servicePrincipalPolicy("sns.amazonaws.com", `FromTopic${c.from.statementId}`, "sqs:SendMessage", queueArn, ref("aws_sns_topic", c.from, "arn"));
  return servicePrincipalPolicy("events.amazonaws.com", `FromRule${c.from.statementId}`, "sqs:SendMessage", queueArn, ref("aws_cloudwatch_event_rule", c.from, "arn"));
}

export const DLQ_SUFFIX = "_dlq";
const QUEUE_NAME_MAX = 80;
const DLQ_NAME_SUFFIX = "-dlq";

export function deadLetterQueueName(queue: NamedNode): Value {
  const fifo = settings.sqs(queue).fifo;
  const base = fifo ? queue.awsName.slice(0, -FIFO_SUFFIX.length) : queue.awsName;
  const tail = `${DLQ_NAME_SUFFIX}${fifo ? FIFO_SUFFIX : ""}`;
  const fitted = physicalNameOverride(queue.node.properties) ? base.slice(0, QUEUE_NAME_MAX - tail.length) : base;
  return str(`${fitted}${tail}`);
}

function deadLetterQueue(queue: NamedNode): Item[] {
  const s = settings.sqs(queue);
  if (!s.deadLetterQueue) return [];
  return [
    resource(
      "aws_sqs_queue",
      queue,
      [
        attr("name", deadLetterQueueName(queue)),
        ...(s.fifo ? [attr("fifo_queue", bool(true))] : []),
        attr("message_retention_seconds", num(SQS_DLQ_RETENTION_SECONDS)),
      ],
      DLQ_SUFFIX,
    ),
  ];
}

const redrivePolicy = (queue: NamedNode): Item =>
  attr(
    "redrive_policy",
    call("jsonencode", obj([["deadLetterTargetArn", ref("aws_sqs_queue", named(queue, DLQ_SUFFIX), "arn")], ["maxReceiveCount", num(settings.sqs(queue).maxReceiveCount)]])),
  );

function resources(t: Topology, queue: NamedNode): Item[] {
  const s = settings.sqs(queue);
  const senders = incoming(t, queue).filter((c) => c.kind === "snsSubscription" || c.kind === "eventTarget");
  const items: Item[] = [
    ...deadLetterQueue(queue),
    resource("aws_sqs_queue", queue, [
      attr("name", str(queue.awsName)),
      ...(s.fifo ? [attr("fifo_queue", bool(true))] : []),
      attr("visibility_timeout_seconds", num(queueVisibilityTimeout(t, queue))),
      attr("message_retention_seconds", num(s.messageRetentionSeconds)),
      ...(s.deadLetterQueue ? [redrivePolicy(queue)] : []),
    ]),
  ];
  if (senders.length)
    items.push(
      resource("aws_sqs_queue_policy", queue, [attr("queue_url", ref("aws_sqs_queue", queue, "id")), attr("policy", policyDocument(senders.map(senderPolicy)))]),
    );
  return items;
}

function warnings(t: Topology, queue: NamedNode): string[] {
  const visibility = queueVisibilityTimeout(t, queue);
  return outgoing(t, queue, "consumeQueue")
    .filter((c) => settings.lambda(c.to).timeoutSeconds > visibility)
    .map(
      (c) =>
        `${title(queue)}: visibility timeout (${visibility} s) is shorter than the timeout of ${title(c.to)} (${settings.lambda(c.to).timeoutSeconds} s), so AWS rejects the event source mapping.`,
    );
}

const consume: ConnectionTerraform = {
  resources: (_t, c) => {
    const queue = settings.sqs(c.from);
    return [
      resource("aws_lambda_event_source_mapping", c, [
        attr("event_source_arn", ref("aws_sqs_queue", c.from, "arn")),
        attr("function_name", ref("aws_lambda_function", c.to, "arn")),
        attr("batch_size", num(queue.batchSize)),
        ...(queue.batchWindowSeconds > 0 ? [attr("maximum_batching_window_in_seconds", num(queue.batchWindowSeconds))] : []),
        attr("function_response_types", strList(["ReportBatchItemFailures"])),
        attr("depends_on", list([raw(`aws_iam_role_policy.${c.to.tfName}`)])),
      ]),
    ];
  },
  summary: () => "event source mapping with partial batch failures (receive/delete granted in the Lambda role)",
  shapes: (c) => [c.to],
};

export const sqsTerraform: TerraformBehavior = {
  connections: { consumeQueue: consume },
  grant: (to) => ({
    statements: [statement(`SendTo${to.statementId}`, ["sqs:SendMessage"], [ref("aws_sqs_queue", to, "arn")])],
    env: [[`${to.envPrefix}_QUEUE_URL`, ref("aws_sqs_queue", to, "url")]],
    summary: "sqs:SendMessage + queue URL env var",
  }),
  resources,
  warnings,
  outputs: (n) => [
    { suffix: "queue_url", value: ref("aws_sqs_queue", n, "url"), description: `Queue URL of ${n.label}` },
    ...(settings.sqs(n).deadLetterQueue
      ? [{ suffix: "dlq_url", value: ref("aws_sqs_queue", named(n, DLQ_SUFFIX), "url"), description: `Dead-letter queue URL of ${n.label}` }]
      : []),
  ],
};
