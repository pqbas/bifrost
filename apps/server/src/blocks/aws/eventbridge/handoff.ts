import type { NamedNode } from "../../../features/terraform/domain/model.js";
import { incoming, outgoing, settings } from "../../../features/terraform/domain/topology.js";
import { arnOf, physical, SAMPLE_ACCOUNT, title as plainTitle, type Place } from "../../../features/handoff/domain/context.js";
import { bullet, code, connectionEffect, fence, header, identity, sections, statusLine, title, todo, type DocInput } from "../../../features/handoff/domain/doc-kit.js";
import { json, SAMPLE_TIME, sampleMessage } from "../../../features/handoff/domain/events.js";
import type { HandoffBehavior } from "../../model.js";
import { RULE_NAME_MAX } from "./terraform.js";

export const sampleDetailType = "EjemploCreado";

export function sampleBusEvent(bus: NamedNode, place: Place): Record<string, unknown> {
  return {
    version: "0",
    id: "6a7e8feb-b491-4cf7-a9f1-bf3703467718",
    "detail-type": sampleDetailType,
    source: bus.kind === "eventbridge" ? settings.eventbridge(bus).eventSource : "bifrost.app",
    account: SAMPLE_ACCOUNT,
    time: SAMPLE_TIME,
    region: place.region,
    resources: [],
    detail: sampleMessage(),
  };
}

export function samplePutEventsEntry(bus: NamedNode, place: Place): Record<string, unknown> {
  return {
    EventBusName: physical(bus, place),
    Source: settings.eventbridge(bus).eventSource,
    DetailType: sampleDetailType,
    Detail: JSON.stringify(sampleMessage()),
  };
}

function eventbridgeDoc(input: DocInput): string {
  const { t, n, place } = input;
  const s = settings.eventbridge(n);
  const ruleName = physical(n, place).slice(0, RULE_NAME_MAX).replace(/-+$/, "");
  const publishers = incoming(t, n, "access");
  const targets = outgoing(t, n);
  return sections(
    header(input, "Bus de eventos con una regla que enruta los eventos que coinciden con su patrón."),
    [identity(input, [bullet("Regla", code(ruleName))]), statusLine(input, "config")].join("\n"),
    "## Patrón de la regla",
    sections(`La regla deja pasar todo evento cuyo source sea ${code(s.eventSource)}. Se cambia en la propiedad **Fuente del evento** del bloque.`, fence("json", json({ source: [s.eventSource] }))).trimEnd(),
    "## Destinos",
    targets.length ? targets.map((c) => `- ${connectionEffect(c)}`).join("\n") : "La regla no tiene destinos, así que los eventos no van a ninguna parte.",
    "## Quién publica",
    publishers.length
      ? publishers.map((c) => `- ${title(c.from)}, con la variable ${code(`${n.envPrefix}_EVENT_BUS_NAME`)} y el permiso ${code("events:PutEvents")}.`).join("\n")
      : "Nadie publica todavía en el diagrama. Se puede publicar con PutEvents desde cualquier servicio con permiso sobre el bus.",
    "## Evento de ejemplo",
    sections("Así llega un evento a los destinos.", fence("json", json(sampleBusEvent(n, place)))).trimEnd(),
    "### Enviar un evento de prueba",
    sections(
      `Guarda esta entrada como ${code("entries.json")} y envíala.`,
      fence("json", json([samplePutEventsEntry(n, place)])),
      fence("bash", `aws events put-events --entries file://entries.json --region ${place.region}`),
    ).trimEnd(),
    "## Pendientes por decidir",
    [
      todo("Definir los detail-type y la forma de detail de cada evento"),
      todo("Afinar el patrón por detail-type o por campos de detail si hay destinos que no necesitan todo"),
      todo("Decidir reintentos y cola de fallidos por destino (Bifrost todavía no los configura)"),
      todo("Decidir si conviene un archivo del bus para poder reproducir eventos"),
    ].join("\n"),
  );
}

export const eventbridgeHandoff: HandoffBehavior = {
  doc: eventbridgeDoc,
  summary: (_t, n) => `Regla por source ${settings.eventbridge(n).eventSource}.`,
  buildRank: 4,
  arn: (name, place, account) => `arn:aws:events:${place.region}:${account}:event-bus/${name}`,
  env: {
    EVENT_BUS_NAME: (to, place) => ({ meaning: `Nombre del bus ${plainTitle(to)}, para PutEvents`, example: physical(to, place) }),
  },
  sdk: {
    node: (env) => [
      'import { EventBridgeClient, PutEventsCommand } from "@aws-sdk/client-eventbridge";',
      `await new EventBridgeClient({}).send(new PutEventsCommand({ Entries: [{ EventBusName: ${env("EVENT_BUS_NAME")}, Source: "...", DetailType: "...", Detail: "{}" }] }));`,
    ],
    python: (env) => [
      "import boto3",
      `boto3.client("events").put_events(Entries=[{"EventBusName": ${env("EVENT_BUS_NAME")}, "Source": "...", "DetailType": "...", "Detail": "{}"}])`,
    ],
  },
  sampleEvent: (_t, trigger, place) => sampleBusEvent(trigger.from, place),
  connections: {
    eventTarget: { effect: (c) => `La regla de ${title(c.from)} envía los eventos que coinciden a ${title(c.to)}.`, trigger: () => "eventbridge" },
  },
};
