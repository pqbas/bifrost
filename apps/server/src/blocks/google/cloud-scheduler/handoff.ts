import { settings } from "../../../features/terraform/domain/topology.js";
import { bullet, code, title, type DocInput } from "../../../features/handoff/domain/doc-kit.js";
import { configDoc } from "../docs.js";
import type { NamedNode, Topology } from "../../../features/terraform/domain/model.js";
import { GoogleBlockHandoff, type GoogleHandoffConnections } from "../contract.js";

class CloudSchedulerHandoff extends GoogleBlockHandoff {
  override readonly buildRank = 3;

  override readonly connections: GoogleHandoffConnections = { schedulerTarget: { effect: (c) => `${title(c.from)} calls ${title(c.to)} on its schedule.`, trigger: () => "scheduler" } };

  doc(input: DocInput): string {
    const s = settings.cloudScheduler(input.n);
    return configDoc(input, {
      what: "Schedule. It creates one job for each connected service.",
      facts: [bullet("Schedule", code(s.schedule)), bullet("Time zone", code(s.timeZone))],
      idle: "It calls nothing yet, so it has no jobs.",
      notes: ["Each call carries a small JSON that says it comes from Cloud Scheduler.", "Two runs can overlap if one takes longer than the interval."],
      decisions: ["Confirm the schedule and the time zone, also when clocks change", "Make the work safe to repeat, because a failed call can be tried again"],
    });
  }

  summary(_t: Topology, n: NamedNode): string {
    return `Runs on ${settings.cloudScheduler(n).schedule} (${settings.cloudScheduler(n).timeZone}).`;
  }
}

export const cloudSchedulerHandoff = new CloudSchedulerHandoff();
