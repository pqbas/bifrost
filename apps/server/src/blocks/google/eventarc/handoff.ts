import { incoming, outgoing, settings } from "../../../features/terraform/domain/topology.js";
import { bullet, code, title, type DocInput } from "../../../features/handoff/domain/doc-kit.js";
import { configDoc } from "../docs.js";
import type { NamedNode, Topology } from "../../../features/terraform/domain/model.js";
import { GoogleBlockHandoff, type GoogleHandoffConnections } from "../contract.js";

class EventarcHandoff extends GoogleBlockHandoff {
  override readonly buildRank = 3;

  override readonly connections: GoogleHandoffConnections = {
    eventarcSource: { effect: (c) => `${title(c.to)} listens to the events of ${title(c.from)}.`, trigger: () => null },
    eventarcTarget: { effect: (c) => `${title(c.from)} sends its events to ${title(c.to)}.`, trigger: () => "eventarc" },
  };

  doc(input: DocInput): string {
    return configDoc(input, {
      what: "Event router. It creates one trigger for each pair of source and target.",
      facts: incoming(input.t, input.n, "eventarcSource").some((c) => c.from.kind === "cloudStorage") ? [bullet("Bucket event", code(settings.eventarc(input.n).storageEvent))] : [],
      idle: "It has no sources and no targets yet.",
      notes: ["Events arrive as an HTTP POST in CloudEvents format, with the type and source in the ce- headers.", "The same event can arrive more than once."],
      decisions: ["Agree on which events each target handles and which it ignores", "Decide what happens to events that always fail"],
    });
  }

  summary(t: Topology, n: NamedNode): string {
    return `Routes ${incoming(t, n, "eventarcSource").length} source(s) to ${outgoing(t, n, "eventarcTarget").length} target(s).`;
  }
}

export const eventarcHandoff = new EventarcHandoff();
