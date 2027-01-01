import {
  BLOCKS,
  blockLabel,
  deployBlockers,
  hasOverrides,
  blockMarks,
  issueText,
  lastRunNote,
  missingItems,
  partialReason,
  stackStateText,
  SYNC_TEXT,
  syncMark,
  type CloudProvider,
  type DeployRun,
  type DeploySettings,
  type DeployStatusResponse,
  type Diagram,
  type LogLine,
  type TerraformWarning,
} from "@bifrost/shared";
import { awsTargetLine } from "./aws/target.js";
import { gcpTargetLine, gcpTargetText } from "./google/target.js";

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
  const zones = diagram.zones.map((z) => `- zone "${z.title}"${z.provider ? ` provider=${z.provider}` : ""} id=${z.id}`);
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
  if (run.gcp) lines.push(`${gcpTargetText(run.gcp)}, account ${run.gcp.account}.`);
  if (run.plan) lines.push(`Plan: +${run.plan.add} ~${run.plan.change} -${run.plan.destroy}.`);
  if (run.adoption) lines.push(`Adoption: ${run.adoption.message}`);
  if (run.error) lines.push(`Error: ${run.error}`);
  for (const d of run.diagnostics) lines.push(`- ${d.severity}: ${d.summary}${d.address ? ` (${d.address})` : ""}${d.detail ? `. ${d.detail}` : ""}`);
  return lines.join("\n");
}

const TARGET_LINES: Readonly<Record<CloudProvider, (settings: DeploySettings) => string>> = { aws: awsTargetLine, gcp: gcpTargetLine };

/** Clouds that a deploy touches, each with where it would go. */
export const targetLines = ({ settings, targets }: Pick<DeployStatusResponse, "settings" | "targets">): string[] => targets.deploy.map((cloud) => TARGET_LINES[cloud](settings));

function deployedText({ deployment, stack }: DeployStatusResponse): string {
  const recorded = `Recorded resources: ${stack.resources}`;
  if (!deployment) return `${recorded}.`;
  const places = [
    deployment.region && `AWS ${deployment.region}`,
    deployment.gcp && `${gcpTargetText(deployment.gcp)}, account ${deployment.gcp.account}`,
  ].filter(Boolean);
  return `${recorded}${places.length ? ` in ${places.join(" and ")}` : ""}, updated ${deployment.updatedAt}.`;
}

function projectStateLines({ stack, run }: DeployStatusResponse): string[] {
  const reason = partialReason(stack);
  const items = missingItems(stack, { block: ({ name, nodeId }) => `${name}, ${nodeId}`, separator: "; " });
  const title = stack.run?.kind === "destroy" && stack.missing.resources.length ? "Left to delete:" : "Missing:";
  const last = lastRunNote(stack, run);
  return [
    `Project state: ${stackStateText(stack)}.`,
    ...(reason ? [reason] : []),
    ...(items.length ? [title, ...items.map(({ text }) => `- ${text}`)] : []),
    ...(last ? [`${last.text}.`] : []),
  ];
}

function cloudStateLines({ sync, deployment }: DeployStatusResponse, diagram: Diagram): string[] {
  const marks = blockMarks(sync, diagram, deployment?.resources ?? []);
  const blocks = diagram.nodes.flatMap((node) => {
    const mark = marks.get(node.id);
    return mark ? [`- ${blockLabel(node)} (${node.id}): ${SYNC_TEXT[mark]}`] : [];
  });
  return [
    `Cloud state: ${SYNC_TEXT[syncMark(sync.state, sync.clouds)]}.`,
    ...(sync.clouds.length ? [`Last successful check: ${sync.checkedAt ?? "never"}.`] : []),
    ...(sync.checking ? ["A check is in progress."] : []),
    ...sync.clouds.flatMap((c) => (c.error ? [c.error.message] : [])),
    ...(blocks.length ? ["Blocks:", ...blocks] : []),
    ...(sync.others.length ? ["Not attributed to any block:", ...sync.others.map((r) => `- ${r.address}: ${issueText(r.issue)}`)] : []),
  ];
}

export function deployStatusText(status: DeployStatusResponse, diagram: Diagram): string {
  const lines = [
    `Target${status.simulated ? " (simulated cloud)" : ""}:`,
    ...targetLines(status).map((line) => `- ${line}`),
    status.stack.state === "in_progress" ? "A run is in progress." : "No run in progress.",
    ...projectStateLines(status),
  ];
  const { deployment } = status;
  lines.push(deployedText(status), ...cloudStateLines(status, diagram));
  if (deployment?.outputs.length) lines.push(`Outputs:\n${deployment.outputs.map((o) => `- ${o.name} = ${o.sensitive ? "(sensitive)" : o.value}`).join("\n")}`);
  lines.push(status.run ? `Last run:\n${runText(status.run)}` : "No runs.");
  return lines.join("\n");
}

export const logText = (lines: readonly LogLine[]): string => lines.map((l) => `[${l.step}] ${l.level === "info" ? "" : `${l.level}: `}${l.text}`).join("\n");
