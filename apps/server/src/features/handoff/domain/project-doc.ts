import { BLOCKS, CLOUD_IDS, CODE_DIR, DEFAULT_PROVIDER, HANDOFF_FILE } from "@bifrost/shared";
import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { serverBlock } from "#server/blocks/registry.js";
import { CLOUD_DOCS } from "./clouds.js";
import { connectionEffect } from "./doc-kit.js";
import { markdown } from "#server/shared/escape.js";
import { cloudOfBlock, title as plainTitle, type Place } from "./context.js";
import type { BlockView } from "./model.js";

const MAX_FLOWS = 30;
const title = (n: NamedNode): string => markdown(plainTitle(n));
const buildRank = (b: BlockView): number => serverBlock(b.kind).handoff.buildRank;

function flows(t: Topology, nodes: readonly NamedNode[]): string[] {
  const next = (n: NamedNode): NamedNode[] => t.connections.filter((c) => c.from === n && c.kind !== "apiToAlb").map((c) => c.to);
  const roots = nodes.filter((n) => t.connections.some((c) => c.from === n) && !t.connections.some((c) => c.to === n));
  const paths: NamedNode[][] = [];
  const walk = (path: NamedNode[]): void => {
    if (paths.length >= MAX_FLOWS) return;
    const last = path[path.length - 1];
    const ahead = last ? next(last).filter((n) => !path.includes(n)) : [];
    if (!ahead.length) {
      if (path.length > 1) paths.push(path);
      return;
    }
    for (const n of ahead) walk([...path, n]);
  };
  for (const root of roots) walk([root]);
  return paths.map((p) => p.map(title).join(" → "));
}

function depthToSink(t: Topology, n: NamedNode, seen: Set<NamedNode> = new Set()): number {
  if (seen.has(n)) return 0;
  const ahead = t.connections.filter((c) => c.from === n).map((c) => c.to);
  return ahead.length ? 1 + Math.max(...ahead.map((a) => depthToSink(t, a, new Set([...seen, n])))) : 0;
}

const link = (b: BlockView): string => `[${CODE_DIR}/${b.slug}/${HANDOFF_FILE}](${CODE_DIR}/${b.slug}/${HANDOFF_FILE})`;

function status(b: BlockView): string {
  if (b.mode === "config") return "open decisions";
  return b.placeholder ? "placeholder" : "own code";
}

function regionLines(t: Topology, nodes: readonly NamedNode[], place: Place): string[] {
  const used = new Set(nodes.map((n) => cloudOfBlock(t, n)));
  const shown = used.size ? CLOUD_IDS.filter((cloud) => used.has(cloud)) : [DEFAULT_PROVIDER];
  return shown.map((cloud) => CLOUD_DOCS[cloud].regionLine(place, shown.length === 1));
}

export interface ProjectDocInput {
  projectName: string;
  t: Topology;
  nodes: readonly NamedNode[];
  blocks: readonly BlockView[];
  place: Place;
  orphans: readonly string[];
}

export function projectDoc({ projectName, t, nodes, blocks, place, orphans }: ProjectDocInput): string {
  const byId = new Map(nodes.map((n) => [n.node.id, n]));
  const code = blocks.filter((b) => b.mode === "code");
  const config = blocks.filter((b) => b.mode === "config");
  const others = nodes.filter((n) => !blocks.some((b) => b.nodeId === n.node.id));
  const ordered = [
    ...[...config].sort((a, b) => buildRank(a) - buildRank(b)),
    ...[...code].sort((a, b) => {
      const na = byId.get(a.nodeId);
      const nb = byId.get(b.nodeId);
      return (na ? depthToSink(t, na) : 0) - (nb ? depthToSink(t, nb) : 0);
    }),
  ];
  const flowLines = flows(t, nodes);
  const placeholders = code.filter((b) => b.placeholder);
  const lines = [
    `# Technical handoff for "${markdown(projectName)}"`,
    "",
    "> Bifrost generates this document from the diagram and rewrites it every time the diagram changes. The code in the folders is yours and Bifrost never overwrites it.",
    "",
    "## How to use this handoff",
    "",
    `This project's infrastructure already deploys with the Bifrost **Deploy** button. What is missing is the code and a few decisions. Every block that needs them has a folder in ${"`"}${CODE_DIR}/${"`"} with its own ${"`"}${HANDOFF_FILE}${"`"}, which explains what triggers it, what it can access, what it must return and how to test it.`,
    "",
    `- **Code folders:** Bifrost writes a starting point that already works. While a file is unchanged, Bifrost updates it when the diagram changes; once you edit it, it is yours and never overwritten.`,
    `- **Deploy:** every deploy packages whatever is in those folders, so the plan shows changes to a function only when its code changes.`,
    ...regionLines(t, nodes, place),
    "",
    "## Architecture",
    "",
    "### Blocks",
    "",
    "| Block | Service | Handoff | Status | Document |",
    "| --- | --- | --- | --- | --- |",
    ...blocks.map((b) => `| ${markdown(b.label)} | ${BLOCKS[b.kind].label} | ${b.mode === "code" ? "code" : "configuration"} | ${status(b)} | ${link(b)} |`),
    ...others.map((n) => `| ${markdown(n.label)} | ${BLOCKS[n.kind].label} | not needed | ready | |`),
    "",
    "### Flows",
    "",
    ...(flowLines.length ? flowLines.map((f) => `- ${f}`) : ["The diagram has no connections yet."]),
    "",
    "### Connections",
    "",
    ...(t.connections.length ? t.connections.map((c) => `- ${connectionEffect(c)}`) : ["No connections."]),
    "",
    "## Build order",
    "",
    "Settle the data and the contracts first, because all the code depends on them. Then build from the bottom up, starting with what calls nothing else.",
    "",
    ...(ordered.length ? ordered.map((b, i) => `${i + 1}. ${b.mode === "config" ? "Decide" : "Build"} ${BLOCKS[b.kind].label} "${markdown(b.label)}". ${markdown(b.summary)} See ${link(b)}.`) : ["No blocks need code or decisions."]),
    "",
    "## How to deploy",
    "",
    "1. Edit the code in its folder and save.",
    "2. Open the project in Bifrost and click **Deploy**. Bifrost runs init, validate, plan and apply, and shows the logs of each step.",
    "3. Check in the plan that only the blocks you touched change.",
    "",
    "## General to-dos",
    "",
    `- [${placeholders.length ? " " : "x"}] Replace the placeholder code${placeholders.length ? ` in ${placeholders.map((b) => markdown(b.label)).join(", ")}` : ""}`,
    "- [ ] Agree on message and event contracts between producers and consumers",
    "- [ ] Define alarms, dashboards and who they notify",
    "- [ ] Review costs and concurrency limits before opening real traffic",
    ...(orphans.length ? ["", "## Folders without a block", "", ...orphans.map((o) => `- ${"`"}${CODE_DIR}/${o}/${"`"} no longer has a block in the diagram and is not deployed.`)] : []),
    "",
  ];
  return lines.join("\n");
}
