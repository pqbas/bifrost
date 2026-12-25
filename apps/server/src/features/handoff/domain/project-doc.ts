import { BLOCKS, CODE_DIR, HANDOFF_FILE } from "@bifrost/shared";
import type { NamedNode, Topology } from "../../terraform/domain/model.js";
import { serverBlock } from "../../../blocks/registry.js";
import { connectionEffect } from "./doc-kit.js";
import { markdown } from "../../../shared/escape.js";
import { title as plainTitle, type Place } from "./context.js";
import type { BlockView } from "./model.js";

const MAX_FLOWS = 30;
const title = (n: NamedNode): string => markdown(plainTitle(n));
const buildRank = (b: BlockView): number => serverBlock(b.kind).handoff.buildRank ?? -1;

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
  if (b.mode === "config") return "decisiones pendientes";
  return b.placeholder ? "provisional" : "con código propio";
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
    `# Entrega técnica de "${markdown(projectName)}"`,
    "",
    "> Bifrost genera este documento a partir del diagrama y lo reescribe cada vez que el diagrama cambia. El código de las carpetas sí es tuyo y Bifrost no lo pisa.",
    "",
    "## Cómo usar esta entrega",
    "",
    `La infraestructura de este proyecto ya se despliega con el botón **Desplegar** de Bifrost. Lo que falta es el código y algunas decisiones. Cada bloque que lo necesita tiene una carpeta en ${"`"}${CODE_DIR}/${"`"} con su propio ${"`"}${HANDOFF_FILE}${"`"}, que explica qué lo dispara, a qué tiene acceso, qué debe devolver y cómo probarlo.`,
    "",
    `- **Carpetas de código:** Bifrost escribe un punto de partida que ya funciona. Mientras un archivo siga igual, Bifrost lo actualiza cuando cambia el diagrama; en cuanto lo editas, es tuyo y nunca se sobrescribe.`,
    `- **Despliegue:** cada despliegue empaqueta lo que haya en esas carpetas, así que el plan muestra cambios en una función solo cuando cambia su código.`,
    `- **Región:** ${"`"}${place.region}${"`"}${place.regionKnown ? "" : " por defecto, o la que se elija al desplegar"}.`,
    "",
    "## Arquitectura",
    "",
    "### Bloques",
    "",
    "| Bloque | Servicio | Entrega | Estado | Documento |",
    "| --- | --- | --- | --- | --- |",
    ...blocks.map((b) => `| ${markdown(b.label)} | ${BLOCKS[b.kind].label} | ${b.mode === "code" ? "código" : "configuración"} | ${status(b)} | ${link(b)} |`),
    ...others.map((n) => `| ${markdown(n.label)} | ${BLOCKS[n.kind].label} | no necesita | listo | |`),
    "",
    "### Flujos",
    "",
    ...(flowLines.length ? flowLines.map((f) => `- ${f}`) : ["El diagrama todavía no tiene conexiones."]),
    "",
    "### Conexiones",
    "",
    ...(t.connections.length ? t.connections.map((c) => `- ${connectionEffect(c)}`) : ["Sin conexiones."]),
    "",
    "## Orden de construcción",
    "",
    "Primero se fijan los datos y los contratos, porque todo el código depende de ellos. Después se programa de abajo hacia arriba, empezando por lo que no llama a nadie más.",
    "",
    ...(ordered.length ? ordered.map((b, i) => `${i + 1}. ${b.mode === "config" ? "Decidir" : "Programar"} ${BLOCKS[b.kind].label} "${markdown(b.label)}". ${markdown(b.summary)} Ver ${link(b)}.`) : ["No hay bloques que necesiten código ni decisiones."]),
    "",
    "## Cómo desplegar",
    "",
    "1. Edita el código en su carpeta y guarda.",
    "2. Abre el proyecto en Bifrost y pulsa **Desplegar**. Bifrost corre init, validate, plan y apply, y muestra los logs de cada paso.",
    "3. Revisa en el plan que solo cambien los bloques que tocaste.",
    "",
    "## Pendientes generales",
    "",
    `- [${placeholders.length ? " " : "x"}] Reemplazar el código provisional${placeholders.length ? ` de ${placeholders.map((b) => markdown(b.label)).join(", ")}` : ""}`,
    "- [ ] Acordar los contratos de mensajes y eventos entre productores y consumidores",
    "- [ ] Definir alarmas, paneles y a quién avisan",
    "- [ ] Revisar costos y límites de concurrencia antes de abrir tráfico real",
    ...(orphans.length ? ["", "## Carpetas sin bloque", "", ...orphans.map((o) => `- ${"`"}${CODE_DIR}/${o}/${"`"} ya no tiene bloque en el diagrama y no se despliega.`)] : []),
    "",
  ];
  return lines.join("\n");
}
