import { BLOCK_KINDS, BLOCK_NAME_MAX, blockNameError, deployBlockers, hasForbiddenNameChars, type BlockKind, type DiagramChange, type DiagramChangesResponse } from "@bifrost/shared";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { BifrostError, BifrostUnavailable, type BifrostClient } from "./bifrost-client.js";
import { connectionRules, fullCatalog } from "./catalog.js";
import { deployStatusText, diagramText, logText, runText, warningsText } from "./format.js";

export interface ToolContext {
  client: BifrostClient;
  webUrl: string;
}

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

const reply = (text: string): ToolResult => ({ content: [{ type: "text", text }] });
const failure = (text: string): ToolResult => ({ content: [{ type: "text", text }], isError: true });

function guarded<A>(work: (args: A) => Promise<string>): (args: A) => Promise<ToolResult> {
  return async (args) => {
    try {
      return reply(await work(args));
    } catch (err) {
      if (err instanceof BifrostUnavailable || err instanceof BifrostError) return failure(err.message);
      return failure(`Error inesperado: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
}

const kind = z.enum(BLOCK_KINDS as [BlockKind, ...BlockKind[]]).describe("Tipo de bloque. Usa get_catalog para ver qué hace cada uno.");
const project = z.string().min(1).describe("Id o nombre exacto del proyecto.");
const blockRef = z.string().min(1).describe("Id o nombre exacto del bloque.");
const singleLine = (what: string) =>
  z.string().refine((text) => !hasForbiddenNameChars(text), { message: `${what} no puede tener saltos de línea, tabulaciones ni caracteres de control.` });
const blockName = z
  .string()
  .max(BLOCK_NAME_MAX, { message: `El nombre admite hasta ${BLOCK_NAME_MAX} caracteres.` })
  .refine((text) => blockNameError(text) === null, { message: "El nombre no puede tener saltos de línea, tabulaciones ni caracteres de control." });
const position = z.object({ x: z.number(), y: z.number() }).describe("Posición en el lienzo. Omítela para que Bifrost ubique el bloque de forma legible.");
const properties = z
  .record(z.string(), z.unknown())
  .describe("Propiedades parciales del bloque, sin kind. Solo los campos que cambian; null vuelve un campo a su valor por defecto. get_catalog lista los campos de cada tipo.");

const addBlock = z.object({
  op: z.literal("addBlock"),
  kind,
  name: blockName.optional().describe("Nombre único en el diagrama. Si falta, se usa el nombre del servicio."),
  properties: properties.optional(),
  position: position.optional(),
  near: blockRef.optional().describe("Ubica el bloque a la derecha de este bloque."),
});
const updateBlock = z.object({ op: z.literal("updateBlock"), block: blockRef, name: blockName.optional(), position: position.optional(), properties: properties.optional() });
const removeBlock = z.object({ op: z.literal("removeBlock"), block: blockRef });
const connect = z.object({ op: z.literal("connect"), from: blockRef, to: blockRef, label: singleLine("La etiqueta").optional().describe("Verbo corto, por ejemplo publica o lee.") });
const disconnect = z.object({ op: z.literal("disconnect"), edge: z.string().optional(), from: blockRef.optional(), to: blockRef.optional() });
const layout = z.object({ op: z.literal("layout") });
const change = z.discriminatedUnion("op", [addBlock, updateBlock, removeBlock, connect, disconnect, layout]);

const toChange = (o: object): DiagramChange => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as unknown as DiagramChange;

const CONNECTIONS = `Conexiones permitidas (origen -> destinos):\n${connectionRules()}`;

export function registerTools(server: McpServer, { client, webUrl }: ToolContext): void {
  const canvasUrl = (id: string): string => new URL(`/projects/${encodeURIComponent(id)}`, webUrl).href;

  async function applied(projectId: string, response: DiagramChangesResponse): Promise<string> {
    const terraform = await client.terraform(projectId).catch(() => null);
    return [
      response.results.map((r) => r.summary).join("\n"),
      "",
      diagramText(response.diagram),
      "",
      terraform ? warningsText(terraform.warnings) : "No pude leer el Terraform generado.",
      "",
      `Si el proyecto está abierto en ${canvasUrl(projectId)}, el lienzo ya muestra los cambios.`,
    ].join("\n");
  }

  async function edit(ref: string, changes: DiagramChange[]): Promise<string> {
    const p = await client.resolveProject(ref);
    return applied(p.id, await client.changeDiagram(p.id, changes));
  }

  server.registerTool(
    "get_catalog",
    {
      title: "Catálogo de bloques",
      description: "Lista todos los tipos de bloque de Bifrost, con qué puede conectarse cada uno y qué propiedades acepta (tipo, rango y valor por defecto). Llámalo antes de diseñar.",
      annotations: { readOnlyHint: true },
    },
    guarded(async () => fullCatalog()),
  );

  server.registerTool(
    "list_projects",
    { title: "Proyectos", description: "Lista los proyectos de Bifrost con su id, bloques, conexiones y estado de despliegue.", annotations: { readOnlyHint: true } },
    guarded(async () => {
      const { root, projects } = await client.listProjects();
      if (!projects.length) return `No hay proyectos en ${root}. Crea uno con create_project.`;
      return [
        `Proyectos en ${root}:`,
        ...projects.map((p) => `- "${p.name}" id=${p.id}: ${p.blocks} bloques, ${p.connections} conexiones, ${p.cloud.resources} recursos desplegados${p.cloud.busy ? ", ejecución en curso" : ""}`),
      ].join("\n");
    }),
  );

  server.registerTool(
    "list_templates",
    { title: "Plantillas", description: "Lista las plantillas de arquitectura con las que se puede crear un proyecto.", annotations: { readOnlyHint: true } },
    guarded(async () => {
      const { templates } = await client.listTemplates();
      if (!templates.length) return "No hay plantillas.";
      return ["Plantillas:", ...templates.map((t) => `- ${t.id}: "${t.name}", ${t.description} (${t.blocks} bloques: ${t.kinds.join(", ")})`)].join("\n");
    }),
  );

  server.registerTool(
    "create_project",
    {
      title: "Crear proyecto",
      description: "Crea un proyecto vacío o copiado de una plantilla (list_templates) y devuelve su id y la URL donde el usuario lo ve en el navegador.",
      inputSchema: z.object({ name: singleLine("El nombre del proyecto").min(1).max(80).describe("Nombre único del proyecto."), template: z.string().optional().describe("Id de la plantilla.") }),
    },
    guarded(async ({ name, template }) => {
      const created = await client.createProject(template ? { name, template } : { name });
      const diagram = await client.getDiagram(created.id);
      return [`Proyecto "${created.name}" creado con id=${created.id} en ${created.folder}.`, `Pídele al usuario que lo abra en ${canvasUrl(created.id)} para ver cómo se dibuja.`, "", diagramText(diagram)].join("\n");
    }),
  );

  server.registerTool(
    "get_diagram",
    { title: "Leer diagrama", description: "Devuelve los bloques (id, tipo, nombre, posición, propiedades cambiadas) y las conexiones de un proyecto.", inputSchema: z.object({ project }), annotations: { readOnlyHint: true } },
    guarded(async ({ project: ref }) => {
      const p = await client.resolveProject(ref);
      return diagramText(await client.getDiagram(p.id));
    }),
  );

  server.registerTool(
    "add_block",
    {
      title: "Agregar bloque",
      description: `Agrega un bloque al diagrama. Sin position, Bifrost lo ubica junto a los bloques con que lo conectes. Tipos: ${BLOCK_KINDS.join(", ")}.`,
      inputSchema: z.object({ project, kind, name: addBlock.shape.name, properties: properties.optional(), position: position.optional(), near: addBlock.shape.near }),
    },
    guarded(async ({ project: ref, ...rest }) => edit(ref, [toChange({ op: "addBlock" as const, ...rest })])),
  );

  server.registerTool(
    "update_block",
    {
      title: "Cambiar bloque",
      description: "Renombra, mueve o cambia propiedades de un bloque. Las propiedades se validan igual que en el inspector y un cambio que rompa una conexión existente se rechaza con el motivo.",
      inputSchema: z.object({ project, block: blockRef, name: blockName.optional(), position: position.optional(), properties: properties.optional() }),
    },
    guarded(async ({ project: ref, ...rest }) => edit(ref, [toChange({ op: "updateBlock" as const, ...rest })])),
  );

  server.registerTool(
    "remove_block",
    { title: "Eliminar bloque", description: "Elimina un bloque y sus conexiones.", inputSchema: z.object({ project, block: blockRef }), annotations: { destructiveHint: true } },
    guarded(async ({ project: ref, block }) => edit(ref, [{ op: "removeBlock", block }])),
  );

  server.registerTool(
    "connect_blocks",
    {
      title: "Conectar bloques",
      description: `Dibuja una flecha de un bloque a otro con las mismas reglas del lienzo. Si AWS no tiene un equivalente, se rechaza con el motivo en español y no se guarda nada.\n${CONNECTIONS}`,
      inputSchema: z.object({ project, from: blockRef, to: blockRef, label: connect.shape.label }),
    },
    guarded(async ({ project: ref, ...rest }) => edit(ref, [toChange({ op: "connect" as const, ...rest })])),
  );

  server.registerTool(
    "disconnect_blocks",
    {
      title: "Desconectar bloques",
      description: "Elimina una conexión por su id (edge), o todas las conexiones de from a to.",
      inputSchema: z.object({ project, edge: z.string().optional(), from: blockRef.optional(), to: blockRef.optional() }),
      annotations: { destructiveHint: true },
    },
    guarded(async ({ project: ref, ...rest }) => edit(ref, [toChange({ op: "disconnect" as const, ...rest })])),
  );

  server.registerTool(
    "apply_changes",
    {
      title: "Aplicar varios cambios",
      description: `Aplica una lista de cambios en orden y en una sola operación: si uno falla no se guarda ninguno y la respuesta dice cuál y por qué. Ideal para dibujar una arquitectura completa de una vez; los cambios pueden referirse por nombre a bloques agregados antes en la misma lista. Operaciones: addBlock, updateBlock, removeBlock, connect, disconnect, layout.\n${CONNECTIONS}`,
      inputSchema: z.object({ project, changes: z.array(change).min(1).max(100) }),
    },
    guarded(async ({ project: ref, changes }) => edit(ref, changes.map(toChange))),
  );

  server.registerTool(
    "layout_diagram",
    { title: "Ordenar diagrama", description: "Reordena todos los bloques por capas de izquierda a derecha siguiendo las flechas. Mueve también los bloques que el usuario ubicó a mano.", inputSchema: z.object({ project }) },
    guarded(async ({ project: ref }) => edit(ref, [{ op: "layout" }])),
  );

  server.registerTool(
    "get_terraform",
    {
      title: "Leer Terraform",
      description: "Devuelve las advertencias del Terraform generado para el diagrama guardado y, si se pide, el contenido de sus archivos.",
      inputSchema: z.object({ project, file: z.string().optional().describe("Nombre de un archivo, por ejemplo main.tf. Usa all para todos. Si falta, solo lista archivos y advertencias.") }),
      annotations: { readOnlyHint: true },
    },
    guarded(async ({ project: ref, file }) => {
      const p = await client.resolveProject(ref);
      const tf = await client.terraform(p.id);
      const lines = [warningsText(tf.warnings), "", `Archivos: ${tf.files.map((f) => `${f.name} (${f.content.split("\n").length} líneas)`).join(", ")}.`];
      if (!file) return lines.join("\n");
      const chosen = file === "all" ? tf.files : tf.files.filter((f) => f.name === file);
      if (!chosen.length) throw new BifrostError(`No existe el archivo ${file}. Archivos: ${tf.files.map((f) => f.name).join(", ")}.`, 404);
      return [...lines, ...chosen.map((f) => `\n--- ${f.name} ---\n${f.content}`)].join("\n");
    }),
  );

  server.registerTool(
    "get_deploy_status",
    {
      title: "Estado del despliegue",
      description: "Lee el estado de despliegue del proyecto: destino AWS, recursos desplegados, salidas y la última ejecución con sus pasos. Solo lectura.",
      inputSchema: z.object({ project }),
      annotations: { readOnlyHint: true },
    },
    guarded(async ({ project: ref }) => {
      const p = await client.resolveProject(ref);
      return deployStatusText(await client.deployStatus(p.id));
    }),
  );

  server.registerTool(
    "get_run_logs",
    {
      title: "Logs de ejecución",
      description: "Lee el log de una ejecución de despliegue o destrucción. Sin runId usa la más reciente. Solo lectura.",
      inputSchema: z.object({
        project,
        runId: z.string().optional(),
        step: z.enum(["prepare", "init", "validate", "plan", "review", "apply", "outputs"]).optional().describe("Solo las líneas de este paso."),
        tail: z.number().int().min(1).max(2000).optional().describe("Últimas N líneas, por defecto 200."),
      }),
      annotations: { readOnlyHint: true },
    },
    guarded(async ({ project: ref, runId, step, tail }) => {
      const p = await client.resolveProject(ref);
      const { runs } = await client.runs(p.id);
      const run = runId ? runs.find((r) => r.id === runId) : [...runs].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
      if (!run) return runId ? `No existe la ejecución ${runId}. Ejecuciones: ${runs.map((r) => r.id).join(", ") || "ninguna"}.` : "Este proyecto todavía no tiene ejecuciones.";
      const log = await client.runLog(p.id, run.id);
      const lines = log.lines.filter((l) => !step || l.step === step).slice(-(tail ?? 200));
      return [runText(run), "", lines.length ? logText(lines) : "Sin líneas de log."].join("\n");
    }),
  );

  server.registerTool(
    "request_deploy",
    {
      title: "Pedir despliegue",
      description: "No despliega. Revisa si el diagrama se puede desplegar y devuelve las instrucciones para que el usuario presione Deploy en Bifrost, porque solo una persona puede confirmar que Bifrost toque AWS.",
      inputSchema: z.object({ project }),
      annotations: { readOnlyHint: true },
    },
    guarded(async ({ project: ref }) => {
      const p = await client.resolveProject(ref);
      const tf = await client.terraform(p.id);
      const blockers = deployBlockers(tf.warnings);
      if (blockers.length) return [`Todavía no se puede desplegar "${p.name}":`, ...blockers.map((w) => `- ${w.message}`), "Corrige esas conexiones y vuelve a revisar."].join("\n");
      return [
        `"${p.name}" está listo para desplegar. Bifrost no despliega desde aquí: solo una persona puede confirmar que toque AWS.`,
        `Dile al usuario que abra ${canvasUrl(p.id)}, presione Deploy en la barra superior y confirme la cuenta, el perfil y la región en el diálogo.`,
        "Luego puedes seguir el avance con get_deploy_status y get_run_logs.",
      ].join("\n");
    }),
  );
}

export const SERVER_INSTRUCTIONS = [
  "Bifrost dibuja arquitectura AWS en un lienzo, genera Terraform y lo despliega solo cuando una persona lo confirma en la interfaz.",
  "Flujo recomendado: get_catalog, list_projects o create_project, apply_changes con todos los bloques y conexiones, get_terraform para revisar advertencias.",
  "Cada cambio aparece en vivo en el lienzo del usuario si tiene el proyecto abierto. Se aplican las mismas reglas del lienzo: una conexión sin equivalente en AWS se rechaza con el motivo.",
  "No existe herramienta para desplegar, destruir ni publicar en GitHub. Para desplegar usa request_deploy y pídele al usuario que presione Deploy.",
  "Escribe al usuario en español neutro.",
].join("\n");
