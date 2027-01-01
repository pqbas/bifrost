import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { incoming, outgoing, settings } from "#server/features/terraform/domain/topology.js";
import { physical, title as plainTitle, type Place, type TriggerFact } from "#server/features/handoff/domain/context.js";
import { bullet, code, connectionEffect, header, identity, sections, statusLine, title, todo, type DocInput } from "#server/features/handoff/domain/doc-kit.js";
import { SAMPLE_TIME } from "#server/features/handoff/domain/events.js";
import { AwsBlockHandoff, type AwsHandoffConnections } from "../contract.js";
import type { EnvMeanings, SdkHints } from "#server/blocks/contract/handoff.js";

class S3Handoff extends AwsBlockHandoff {
  override readonly buildRank = 2;

  override readonly connections: AwsHandoffConnections = {
    s3Notification: { effect: (c) => `${title(c.from)} notifies ${title(c.to)} every time an object is created.`, trigger: () => "s3" },
  };

  doc(input: DocInput): string {
    const { t, n, place } = input;
    const users = incoming(t, n, "access");
    const notified = outgoing(t, n, "s3Notification");
    return sections(
      header(input, "Object bucket."),
      [identity(input, [bullet("Versioning", settings.s3(n).versioning ? "enabled" : "disabled")]), statusLine(input, "config")].join("\n"),
      "## Who uses it",
      users.length ? users.map((c) => `- ${title(c.from)}, with the variable ${code(`${n.envPrefix}_BUCKET_NAME`)} and object read and write permissions.`).join("\n") : "Nothing in the diagram uses it yet.",
      "## Notifications",
      notified.length ? notified.map((c) => `- ${connectionEffect(c)}`).join("\n") : "It notifies no one when objects arrive.",
      "## Open decisions",
      [
        todo("Define the key structure (prefixes by type, date or customer)"),
        todo("Decide lifecycle rules and whether objects are deleted or archived"),
        ...(notified.length ? [todo("Limit the notification to a prefix or suffix if not every object should trigger the Lambda")] : []),
      ].join("\n"),
    );
  }

  summary(): string {
    return "Key structure to define.";
  }

  override arn(name: string): string {
    return `arn:aws:s3:::${name}`;
  }

  override env(): EnvMeanings {
    return {
      BUCKET_NAME: (to, place) => ({ meaning: `Name of the bucket ${plainTitle(to)}`, example: physical(to, place) }),
    };
  }

  override sdk(): SdkHints {
    return {
      node: (env) => [
        'import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";',
        `await new S3Client({}).send(new PutObjectCommand({ Bucket: ${env("BUCKET_NAME")}, Key: "folder/file.json", Body: "{}" }));`,
      ],
      python: (env) => ["import boto3", `boto3.client("s3").put_object(Bucket=${env("BUCKET_NAME")}, Key="folder/file.json", Body=b"{}")`],
    };
  }

  override sampleEvent(_t: Topology, trigger: TriggerFact, place: Place): unknown {
    return this.s3Event(trigger.from, place);
  }

  private s3Event(bucket: NamedNode, place: Place): Record<string, unknown> {
    const name = physical(bucket, place);
    return {
      Records: [
        {
          eventVersion: "2.1",
          eventSource: "aws:s3",
          awsRegion: place.region,
          eventTime: SAMPLE_TIME,
          eventName: "ObjectCreated:Put",
          s3: {
            s3SchemaVersion: "1.0",
            bucket: { name, arn: `arn:aws:s3:::${name}` },
            object: { key: "uploads/document+1.pdf", size: 102400, eTag: "0123456789abcdef0123456789abcdef", sequencer: "0A1B2C3D4E5F678901" },
          },
        },
      ],
    };
  }
}

export const s3Handoff = new S3Handoff();
