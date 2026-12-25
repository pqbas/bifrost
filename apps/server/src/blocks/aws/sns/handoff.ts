import type { NamedNode } from "../../../features/terraform/domain/model.js";
import { incoming, outgoing, settings } from "../../../features/terraform/domain/topology.js";
import { arnOf, physical, SAMPLE_ACCOUNT, title as plainTitle, type Place } from "../../../features/handoff/domain/context.js";
import { bullet, code, connectionEffect, fence, header, identity, sections, statusLine, title, todo, type DocInput } from "../../../features/handoff/domain/doc-kit.js";
import { json, SAMPLE_TIME, sampleMessage } from "../../../features/handoff/domain/events.js";
import type { HandoffBehavior } from "../../model.js";

function snsEvent(topic: NamedNode, place: Place): Record<string, unknown> {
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

function snsDoc(input: DocInput): string {
  const { t, n, place } = input;
  const publishers = incoming(t, n, "access");
  const subs = outgoing(t, n, "snsSubscription");
  return sections(
    header(input, "Tema de publicación y suscripción. Reparte cada mensaje a todos sus suscriptores."),
    [identity(input), statusLine(input, "config")].join("\n"),
    "## Quién publica",
    publishers.length
      ? publishers.map((c) => `- ${title(c.from)}, con la variable ${code(`${n.envPrefix}_TOPIC_ARN`)} y el permiso ${code("sns:Publish")}.`).join("\n")
      : "Nadie publica todavía en el diagrama. Dibuja una flecha desde una Lambda, EC2 o Fargate hacia el tema, o publica desde fuera con el ARN de arriba.",
    "## A quién entrega",
    subs.length
      ? subs.map((c) => `- ${title(c.to)}${c.to.kind === "sqs" ? ", con entrega cruda (el cuerpo del mensaje SQS es exactamente lo publicado)" : ", que recibe el sobre de SNS con el mensaje en Records[0].Sns.Message"}.`).join("\n")
      : "No tiene suscriptores, así que los mensajes publicados se pierden.",
    "## Contrato del mensaje",
    sections(
      "Bifrost no fija el formato. Recomendamos JSON con un campo type que diga qué pasó, para filtrar y versionar sin romper a nadie. Un ejemplo de partida es este.",
      fence("json", json(sampleMessage())),
    ).trimEnd(),
    "### Publicar un mensaje de prueba",
    fence("bash", `aws sns publish --topic-arn ${arnOf(n, place)} --message '${JSON.stringify(sampleMessage())}' --region ${place.region}`),
    "## Filtros por suscripción",
    sections(
      "Cada suscriptor recibe hoy todos los mensajes. Si alguno solo necesita una parte, se le puede poner una filter policy sobre el cuerpo del mensaje (Bifrost todavía no la configura). Por ejemplo, para recibir solo los mensajes de un tipo se usaría esta.",
      fence("json", json({ type: ["ejemplo.creado"] })),
      subs.length ? subs.map((c) => `- ${title(c.to)}, ¿necesita todos los mensajes o solo algunos tipos?`).join("\n") : false,
    ).trimEnd(),
    "## Pendientes por decidir",
    [
      todo("Acordar y documentar el formato del mensaje con quienes publican y consumen"),
      todo("Decidir si algún suscriptor necesita filter policy"),
      todo("Decidir si el tema necesita cifrado con KMS propio"),
    ].join("\n"),
  );
}

export const snsHandoff: HandoffBehavior = {
  doc: snsDoc,
  summary: (t, n) => `Entrega a ${outgoing(t, n, "snsSubscription").length} suscriptor(es).`,
  buildRank: 3,
  arn: (name, place, account) => `arn:aws:sns:${place.region}:${account}:${name}`,
  env: {
    TOPIC_ARN: (to, place) => ({ meaning: `ARN del tema ${plainTitle(to)}, para Publish`, example: arnOf(to, place, SAMPLE_ACCOUNT) }),
  },
  sdk: {
    node: (env) => [
      'import { SNSClient, PublishCommand } from "@aws-sdk/client-sns";',
      `await new SNSClient({}).send(new PublishCommand({ TopicArn: ${env("TOPIC_ARN")}, Message: JSON.stringify({ id: "1" }) }));`,
    ],
    python: (env) => ["import boto3", `boto3.client("sns").publish(TopicArn=${env("TOPIC_ARN")}, Message=json.dumps({"id": "1"}))`],
  },
  sampleEvent: (_t, trigger, place) => snsEvent(trigger.from, place),
  connections: {
    snsSubscription: { effect: (c) => `${title(c.from)} entrega cada mensaje a ${title(c.to)}.`, trigger: () => "sns" },
  },
};
