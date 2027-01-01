import { outgoing, settings } from "#server/features/terraform/domain/topology.js";
import { GCP_PROJECT_TEXT } from "#server/features/handoff/domain/google/context.js";
import { physical, title as plainTitle } from "#server/features/handoff/domain/context.js";
import { bullet, title, type DocInput } from "#server/features/handoff/domain/doc-kit.js";
import { configDoc } from "../docs.js";
import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { GoogleBlockHandoff, type GoogleHandoffConnections } from "../contract.js";
import type { EnvMeanings } from "#server/blocks/contract/handoff.js";

class PubsubHandoff extends GoogleBlockHandoff {
  override readonly buildRank = 3;

  override readonly connections: GoogleHandoffConnections = { pubsubPush: { effect: (c) => `${title(c.from)} sends every message to ${title(c.to)}.`, trigger: () => "pubsub" } };

  doc(input: DocInput): string {
    return configDoc(input, {
      what: "Message topic. Every connected service receives each message.",
      facts: [bullet("Time to answer", `${settings.pubsub(input.n).ackDeadlineSeconds} s before the message is sent again`)],
      idle: "Nothing in the diagram publishes to it or receives from it yet.",
      notes: ["A message arrives as an HTTP POST with its data in base64 in message.data. A 2xx answer marks it as done.", "The same message can arrive more than once and out of order."],
      decisions: ["Agree on and document the message format with publishers and consumers", "Decide what happens to messages that always fail (dead-letter topic, which Bifrost doesn't configure yet)"],
    });
  }

  summary(t: Topology, n: NamedNode): string {
    return `Delivers to ${outgoing(t, n).length} service(s).`;
  }

  override env(): EnvMeanings {
    return { TOPIC: (to, place) => ({ meaning: `Full name of the topic ${plainTitle(to)}`, example: `projects/${GCP_PROJECT_TEXT}/topics/${physical(to, place)}` }) };
  }
}

export const pubsubHandoff = new PubsubHandoff();
