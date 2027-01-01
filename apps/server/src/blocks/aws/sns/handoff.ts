import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { incoming, outgoing } from "#server/features/terraform/domain/topology.js";
import { arnOf, SAMPLE_ACCOUNT } from "#server/features/handoff/domain/aws/context.js";
import { title as plainTitle, type Place, type TriggerFact } from "#server/features/handoff/domain/context.js";
import { code, fence, header, identity, sections, statusLine, title, todo, type DocInput } from "#server/features/handoff/domain/doc-kit.js";
import { json, SAMPLE_TIME, sampleMessage } from "#server/features/handoff/domain/events.js";
import { AwsBlockHandoff, type AwsHandoffConnections } from "../contract.js";
import type { EnvMeanings, SdkHints } from "#server/blocks/contract/handoff.js";

class SnsHandoff extends AwsBlockHandoff {
  override readonly buildRank = 3;

  override readonly connections: AwsHandoffConnections = {
    snsSubscription: { effect: (c) => `${title(c.from)} delivers every message to ${title(c.to)}.`, trigger: () => "sns" },
  };

  doc(input: DocInput): string {
    const { t, n, place } = input;
    const publishers = incoming(t, n, "access");
    const subs = outgoing(t, n, "snsSubscription");
    return sections(
      header(input, "Publish-subscribe topic. It fans out every message to all its subscribers."),
      [identity(input), statusLine(input, "config")].join("\n"),
      "## Who publishes",
      publishers.length
        ? publishers.map((c) => `- ${title(c.from)}, with the variable ${code(`${n.envPrefix}_TOPIC_ARN`)} and the ${code("sns:Publish")} permission.`).join("\n")
        : "Nothing in the diagram publishes yet. Draw an arrow from a Lambda, EC2 or Fargate to the topic, or publish from outside with the ARN above.",
      "## Who it delivers to",
      subs.length
        ? subs.map((c) => `- ${title(c.to)}${c.to.kind === "sqs" ? ", with raw delivery (the SQS message body is exactly what was published)" : ", which receives the SNS envelope with the message in Records[0].Sns.Message"}.`).join("\n")
        : "It has no subscribers, so published messages are lost.",
      "## Message contract",
      sections(
        "Bifrost does not set the format. We recommend JSON with a type field that says what happened, so you can filter and version without breaking anyone. Here is a starting example.",
        fence("json", json(sampleMessage())),
      ).trimEnd(),
      "### Publish a test message",
      fence("bash", `aws sns publish --topic-arn ${arnOf(n, place)} --message '${JSON.stringify(sampleMessage())}' --region ${place.region}`),
      "## Subscription filters",
      sections(
        "Today every subscriber receives every message. If one only needs some of them, it can get a filter policy on the message body (Bifrost does not configure it yet). For example, this one receives only messages of one type.",
        fence("json", json({ type: ["sample.created"] })),
        subs.length ? subs.map((c) => `- ${title(c.to)}, does it need every message or only some types?`).join("\n") : false,
      ).trimEnd(),
      "## Open decisions",
      [
        todo("Agree on and document the message format with publishers and consumers"),
        todo("Decide whether any subscriber needs a filter policy"),
        todo("Decide whether the topic needs encryption with its own KMS key"),
      ].join("\n"),
    );
  }

  summary(t: Topology, n: NamedNode): string {
    return `Delivers to ${outgoing(t, n, "snsSubscription").length} subscriber(s).`;
  }

  override arn(name: string, place: Place, account: string): string {
    return `arn:aws:sns:${place.region}:${account}:${name}`;
  }

  override env(): EnvMeanings {
    return {
      TOPIC_ARN: (to, place) => ({ meaning: `ARN of the topic ${plainTitle(to)}, for Publish`, example: arnOf(to, place, SAMPLE_ACCOUNT) }),
    };
  }

  override sdk(): SdkHints {
    return {
      node: (env) => [
        'import { SNSClient, PublishCommand } from "@aws-sdk/client-sns";',
        `await new SNSClient({}).send(new PublishCommand({ TopicArn: ${env("TOPIC_ARN")}, Message: JSON.stringify({ id: "1" }) }));`,
      ],
      python: (env) => ["import boto3", `boto3.client("sns").publish(TopicArn=${env("TOPIC_ARN")}, Message=json.dumps({"id": "1"}))`],
    };
  }

  override sampleEvent(_t: Topology, trigger: TriggerFact, place: Place): unknown {
    return this.snsEvent(trigger.from, place);
  }

  private snsEvent(topic: NamedNode, place: Place): Record<string, unknown> {
    const topicArn = arnOf(topic, place, SAMPLE_ACCOUNT);
    return {
      Records: [
        {
          EventVersion: "1.0",
          EventSubscriptionArn: `${topicArn}:2bcfbf39-05c3-41de-beaa-fcfcc21c8f55`,
          EventSource: "aws:sns",
          Sns: {
            SignatureVersion: "1",
            Timestamp: SAMPLE_TIME,
            Signature: "EXAMPLE",
            SigningCertUrl: "EXAMPLE",
            MessageId: "95df01b4-ee98-5cb9-9903-4c221d41eb5e",
            Message: JSON.stringify(sampleMessage()),
            MessageAttributes: {},
            Type: "Notification",
            UnsubscribeUrl: "EXAMPLE",
            TopicArn: topicArn,
            Subject: null,
          },
        },
      ],
    };
  }
}

export const snsHandoff = new SnsHandoff();
