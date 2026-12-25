import type { NamedNode } from "../../../features/terraform/domain/model.js";
import { incoming, outgoing, settings } from "../../../features/terraform/domain/topology.js";
import { arnOf, physical, SAMPLE_ACCOUNT, title as plainTitle, type Place } from "../../../features/handoff/domain/context.js";
import { bullet, code, connectionEffect, fence, header, identity, sections, statusLine, title, todo, type DocInput } from "../../../features/handoff/domain/doc-kit.js";
import { json, SAMPLE_TIME, sampleMessage } from "../../../features/handoff/domain/events.js";
import type { HandoffBehavior } from "../../model.js";

function s3Event(bucket: NamedNode, place: Place): Record<string, unknown> {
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
          object: { key: "entradas/documento+1.pdf", size: 102400, eTag: "0123456789abcdef0123456789abcdef", sequencer: "0A1B2C3D4E5F678901" },
        },
      },
    ],
  };
}

function s3Doc(input: DocInput): string {
  const { t, n, place } = input;
  const users = incoming(t, n, "access");
  const notified = outgoing(t, n, "s3Notification");
  return sections(
    header(input, "Bucket de objetos."),
    [identity(input, [bullet("Versionado", settings.s3(n).versioning ? "activado" : "desactivado")]), statusLine(input, "config")].join("\n"),
    "## Quién lo usa",
    users.length ? users.map((c) => `- ${title(c.from)}, con la variable ${code(`${n.envPrefix}_BUCKET_NAME`)} y permisos de lectura y escritura de objetos.`).join("\n") : "Nadie lo usa todavía en el diagrama.",
    "## Notificaciones",
    notified.length ? notified.map((c) => `- ${connectionEffect(c)}`).join("\n") : "No avisa a nadie cuando llegan objetos.",
    "## Pendientes por decidir",
    [
      todo("Definir la estructura de claves (prefijos por tipo, fecha o cliente)"),
      todo("Decidir reglas de ciclo de vida y si los objetos se borran o archivan"),
      ...(notified.length ? [todo("Limitar la notificación a un prefijo o sufijo si no todos los objetos deben disparar la Lambda")] : []),
    ].join("\n"),
  );
}

export const s3Handoff: HandoffBehavior = {
  doc: s3Doc,
  summary: () => "Estructura de claves por definir.",
  buildRank: 2,
  arn: (name) => `arn:aws:s3:::${name}`,
  env: {
    BUCKET_NAME: (to, place) => ({ meaning: `Nombre del bucket ${plainTitle(to)}`, example: physical(to, place) }),
  },
  sdk: {
    node: (env) => [
      'import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";',
      `await new S3Client({}).send(new PutObjectCommand({ Bucket: ${env("BUCKET_NAME")}, Key: "carpeta/archivo.json", Body: "{}" }));`,
    ],
    python: (env) => ["import boto3", `boto3.client("s3").put_object(Bucket=${env("BUCKET_NAME")}, Key="carpeta/archivo.json", Body=b"{}")`],
  },
  sampleEvent: (_t, trigger, place) => s3Event(trigger.from, place),
  connections: {
    s3Notification: { effect: (c) => `${title(c.from)} avisa a ${title(c.to)} cada vez que se crea un objeto.`, trigger: () => "s3" },
  },
};
