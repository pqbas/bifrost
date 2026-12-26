import {
  BLOCKS,
  blockLabel,
  deployBlockers,
  hasOverrides,
  type DeployRun,
  type DeployStatusResponse,
  type Diagram,
  type LogLine,
  type TerraformWarning,
} from "@bifrost/shared";

export function diagramText(diagram: Diagram): string {
  const byId = new Map(diagram.nodes.map((n) => [n.id, n]));
  const name = (id: string): string => {
    const n = byId.get(id);
    return n ? `"${blockLabel(n)}"` : id;
  };
  const blocks = diagram.nodes.map((n) => {
    const props = hasOverrides(n.properties) ? ` properties=${JSON.stringify(Object.fromEntries(Object.entries(n.properties ?? {}).filter(([k]) => k !== "kind")))}` : "";
    return `- "${blockLabel(n)}" [${n.kind}, ${BLOCKS[n.kind].label}] id=${n.id} at (${n.position.x}, ${n.position.y})${props}`;
  });
  const wires = diagram.edges.map((e) => `- ${name(e.source)} -> ${name(e.target)}${e.label ? ` "${e.label}"` : ""} id=${e.id}`);
  const zones = diagram.zones.map((z) => `- zone "${z.title}" id=${z.id}`);
  return [
    `Diagram "${diagram.name}"${diagram.updatedAt ? ` (revision ${diagram.updatedAt})` : ""}: ${diagram.nodes.length} block${diagram.nodes.length === 1 ? "" : "s"}, ${diagram.edges.length} connection${diagram.edges.length === 1 ? "" : "s"}.`,
    blocks.length ? `Blocks:\n${blocks.join("\n")}` : "No blocks.",
    wires.length ? `Connections:\n${wires.join("\n")}` : "No connections.",
    ...(zones.length ? [`Zones:\n${zones.join("\n")}`] : []),
  ].join("\n");
}

export function warningsText(warnings: readonly TerraformWarning[]): string {
  if (!warnings.length) return "Terraform has no warnings.";
  const blockers = deployBlockers(warnings).length;
  return [
    `Terraform has ${warnings.length} warning${warnings.length === 1 ? "" : "s"}${blockers ? `, ${blockers} block${blockers === 1 ? "s" : ""} the deploy` : ""}:`,
    ...warnings.map((w) => `- ${w.blocksDeploy ? "[blocks deploy] " : ""}${w.message}`),
  ].join("\n");
}

const STEP_TEXT: Record<string, string> = {
  pending: "pending",
  running: "running",
  waiting: "waiting for approval",
  succeeded: "ok",
  failed: "failed",
  skipped: "skipped",
  cancelled: "cancelled",
};

export function runText(run: DeployRun): string {
  const lines = [
    `Run ${run.id} (${run.kind === "deploy" ? "deploy" : "destroy"}): ${run.status}, created ${run.createdAt}${run.finishedAt ? `, finished ${run.finishedAt}` : ""}.`,
    `Steps: ${run.steps.map((s) => `${s.id} ${STEP_TEXT[s.status] ?? s.status}`).join(", ")}.`,
  ];
  if (run.plan) lines.push(`Plan: +${run.plan.add} ~${run.plan.change} -${run.plan.destroy}.`);
  if (run.error) lines.push(`Error: ${run.error}`);
  for (const d of run.diagnostics) lines.push(`- ${d.severity}: ${d.summary}${d.address ? ` (${d.address})` : ""}${d.detail ? `. ${d.detail}` : ""}`);
  return lines.join("\n");
}

export function deployStatusText(status: DeployStatusResponse): string {
  const lines = [
    `Target: profile ${status.settings.profile}, region ${status.settings.region}${status.simulated ? " (simulated cloud)" : ""}.`,
    status.busy ? "A run is in progress." : "No run in progress.",
  ];
  const deployment = status.deployment;
  lines.push(deployment ? `Deployed: ${deployment.resources.length} resources in ${deployment.region}, updated ${deployment.updatedAt}.` : "Nothing deployed yet.");
  if (deployment?.outputs.length) lines.push(`Outputs:\n${deployment.outputs.map((o) => `- ${o.name} = ${o.sensitive ? "(sensitive)" : o.value}`).join("\n")}`);
  lines.push(status.run ? `Last run:\n${runText(status.run)}` : "No runs.");
  return lines.join("\n");
}

export const logText = (lines: readonly LogLine[]): string => lines.map((l) => `[${l.step}] ${l.level === "info" ? "" : `${l.level}: `}${l.text}`).join("\n");
