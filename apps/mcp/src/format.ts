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
    const props = hasOverrides(n.properties) ? ` propiedades=${JSON.stringify(Object.fromEntries(Object.entries(n.properties ?? {}).filter(([k]) => k !== "kind")))}` : "";
    return `- "${blockLabel(n)}" [${n.kind}, ${BLOCKS[n.kind].label}] id=${n.id} en (${n.position.x}, ${n.position.y})${props}`;
  });
  const wires = diagram.edges.map((e) => `- ${name(e.source)} -> ${name(e.target)}${e.label ? ` "${e.label}"` : ""} id=${e.id}`);
  const zones = diagram.zones.map((z) => `- zona "${z.title}" id=${z.id}`);
  return [
    `Diagrama "${diagram.name}"${diagram.updatedAt ? ` (revisión ${diagram.updatedAt})` : ""}: ${diagram.nodes.length} bloques, ${diagram.edges.length} conexiones.`,
    blocks.length ? `Bloques:\n${blocks.join("\n")}` : "Sin bloques.",
    wires.length ? `Conexiones:\n${wires.join("\n")}` : "Sin conexiones.",
    ...(zones.length ? [`Zonas:\n${zones.join("\n")}`] : []),
  ].join("\n");
}

export function warningsText(warnings: readonly TerraformWarning[]): string {
  if (!warnings.length) return "Terraform sin advertencias.";
  const blockers = deployBlockers(warnings).length;
  return [
    `Terraform con ${warnings.length} advertencia${warnings.length === 1 ? "" : "s"}${blockers ? `, ${blockers} impide${blockers === 1 ? "" : "n"} desplegar` : ""}:`,
    ...warnings.map((w) => `- ${w.blocksDeploy ? "[bloquea el despliegue] " : ""}${w.message}`),
  ].join("\n");
}

const STEP_TEXT: Record<string, string> = {
  pending: "pendiente",
  running: "en curso",
  waiting: "esperando aprobación",
  succeeded: "ok",
  failed: "falló",
  skipped: "omitido",
  cancelled: "cancelado",
};

export function runText(run: DeployRun): string {
  const lines = [
    `Ejecución ${run.id} (${run.kind === "deploy" ? "despliegue" : "destrucción"}): ${run.status}, creada ${run.createdAt}${run.finishedAt ? `, terminó ${run.finishedAt}` : ""}.`,
    `Pasos: ${run.steps.map((s) => `${s.id} ${STEP_TEXT[s.status] ?? s.status}`).join(", ")}.`,
  ];
  if (run.plan) lines.push(`Plan: +${run.plan.add} ~${run.plan.change} -${run.plan.destroy}.`);
  if (run.error) lines.push(`Error: ${run.error}`);
  for (const d of run.diagnostics) lines.push(`- ${d.severity}: ${d.summary}${d.address ? ` (${d.address})` : ""}${d.detail ? `. ${d.detail}` : ""}`);
  return lines.join("\n");
}

export function deployStatusText(status: DeployStatusResponse): string {
  const lines = [
    `Destino: perfil ${status.settings.profile}, región ${status.settings.region}${status.simulated ? " (nube simulada)" : ""}.`,
    status.busy ? "Hay una ejecución en curso." : "No hay ejecuciones en curso.",
  ];
  const deployment = status.deployment;
  lines.push(deployment ? `Desplegado: ${deployment.resources.length} recursos en ${deployment.region}, actualizado ${deployment.updatedAt}.` : "Nada desplegado todavía.");
  if (deployment?.outputs.length) lines.push(`Salidas:\n${deployment.outputs.map((o) => `- ${o.name} = ${o.sensitive ? "(sensible)" : o.value}`).join("\n")}`);
  lines.push(status.run ? `Última ejecución:\n${runText(status.run)}` : "Sin ejecuciones.");
  return lines.join("\n");
}

export const logText = (lines: readonly LogLine[]): string => lines.map((l) => `[${l.step}] ${l.level === "info" ? "" : `${l.level}: `}${l.text}`).join("\n");
