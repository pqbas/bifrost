import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { incoming, outgoing } from "#server/features/terraform/domain/topology.js";
import { connectionEffect, header, identity, sections, statusLine, todo, type DocInput } from "#server/features/handoff/domain/doc-kit.js";

export interface ConfigDoc {
  what: string;
  facts?: string[];
  /** Text shown when nothing in the diagram is connected to the block. */
  idle: string;
  notes?: string[];
  extraSections?: ReadonlyArray<{ title: string; body: string }>;
  decisions: string[];
}

const effects = (t: Topology, n: NamedNode): string[] => [...incoming(t, n), ...outgoing(t, n)].map((c) => `- ${connectionEffect(c)}`);

/** Document of a Google Cloud block that has no code of its own. */
export function configDoc(input: DocInput, { what, facts = [], idle, notes = [], extraSections = [], decisions }: ConfigDoc): string {
  const wires = effects(input.t, input.n);
  return sections(
    header(input, what),
    [identity(input, facts), statusLine(input, "config")].join("\n"),
    "## Connections",
    wires.length ? wires.join("\n") : idle,
    ...(notes.length ? ["## Good to know", notes.map((n) => `- ${n}`).join("\n")] : []),
    ...extraSections.flatMap(({ title, body }) => [`## ${title}`, body]),
    "## Open decisions",
    decisions.map((d) => todo(d)).join("\n"),
  );
}
