import type { NamedNode } from "../../../features/terraform/domain/model.js";
import { incoming, outgoing, settings } from "../../../features/terraform/domain/topology.js";
import { arnOf, physical, SAMPLE_ACCOUNT, title as plainTitle, type Place } from "../../../features/handoff/domain/context.js";
import { bullet, code, connectionEffect, fence, header, identity, sections, statusLine, title, todo, type DocInput } from "../../../features/handoff/domain/doc-kit.js";
import { json, SAMPLE_TIME, sampleMessage } from "../../../features/handoff/domain/events.js";
import type { HandoffBehavior } from "../../model.js";
import { RULE_NAME_MAX } from "./terraform.js";

export const sampleDetailType = "SampleCreated";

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
    header(input, "Event bus with a rule that routes the events matching its pattern."),
    [identity(input, [bullet("Rule", code(ruleName))]), statusLine(input, "config")].join("\n"),
    "## Rule pattern",
    sections(`The rule lets through every event whose source is ${code(s.eventSource)}. Change it in the block's **Event source** property.`, fence("json", json({ source: [s.eventSource] }))).trimEnd(),
    "## Targets",
    targets.length ? targets.map((c) => `- ${connectionEffect(c)}`).join("\n") : "The rule has no targets, so events go nowhere.",
    "## Who publishes",
    publishers.length
      ? publishers.map((c) => `- ${title(c.from)}, with the variable ${code(`${n.envPrefix}_EVENT_BUS_NAME`)} and the ${code("events:PutEvents")} permission.`).join("\n")
      : "Nothing in the diagram publishes yet. Any service with permission on the bus can publish with PutEvents.",
    "## Sample event",
    sections("This is how an event reaches the targets.", fence("json", json(sampleBusEvent(n, place)))).trimEnd(),
    "### Send a test event",
    sections(
      `Save this entry as ${code("entries.json")} and send it.`,
      fence("json", json([samplePutEventsEntry(n, place)])),
      fence("bash", `aws events put-events --entries file://entries.json --region ${place.region}`),
    ).trimEnd(),
    "## Open decisions",
    [
      todo("Define the detail-type values and the detail shape of each event"),
      todo("Narrow the pattern by detail-type or detail fields if some targets do not need everything"),
      todo("Decide retries and a dead-letter queue per target (Bifrost does not configure them yet)"),
      todo("Decide whether a bus archive is worth having to replay events"),
    ].join("\n"),
  );
}

export const eventbridgeHandoff: HandoffBehavior = {
  doc: eventbridgeDoc,
  summary: (_t, n) => `Rule by source ${settings.eventbridge(n).eventSource}.`,
  buildRank: 4,
  arn: (name, place, account) => `arn:aws:events:${place.region}:${account}:event-bus/${name}`,
  env: {
    EVENT_BUS_NAME: (to, place) => ({ meaning: `Name of the bus ${plainTitle(to)}, for PutEvents`, example: physical(to, place) }),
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
    eventTarget: { effect: (c) => `The rule on ${title(c.from)} sends matching events to ${title(c.to)}.`, trigger: () => "eventbridge" },
  },
};
