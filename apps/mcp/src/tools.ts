import { BLOCK_KINDS, BLOCK_NAME_MAX, blockNameError, CLOUD_PROVIDERS, deployBlockers, hasForbiddenNameChars, runTargets, type BlockKind, type DiagramChange, type DiagramChangesResponse } from "@bifrost/shared";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { BifrostError, BifrostUnavailable, type BifrostClient } from "./bifrost-client.js";
import { connectionRules, fullCatalog } from "./catalog.js";
import { deployStatusText, diagramText, logText, runText, targetLines, warningsText } from "./format.js";
import { gcpTargetText } from "./google/target.js";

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
      return failure(`Unexpected error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
}

const kind = z.enum(BLOCK_KINDS as [BlockKind, ...BlockKind[]]).describe("Block type. Use get_catalog to see what each one does.");
const project = z.string().min(1).describe("Project ID or exact name.");
const blockRef = z.string().min(1).describe("Block ID or exact name.");
const singleLine = (what: string) =>
  z.string().refine((text) => !hasForbiddenNameChars(text), { message: `${what} can't contain line breaks, tabs or control characters.` });
const blockName = z
  .string()
  .max(BLOCK_NAME_MAX, { message: `The name can have up to ${BLOCK_NAME_MAX} characters.` })
  .refine((text) => blockNameError(text) === null, { message: "The name can't contain line breaks, tabs or control characters." });
const position = z.object({ x: z.number(), y: z.number() }).describe("Position on the canvas. Leave it out so Bifrost places the block where it reads well.");
const properties = z
  .record(z.string(), z.unknown())
  .describe("Partial block properties, without kind. Only the fields that change; null resets a field to its default. get_catalog lists the fields of each type.");

const addBlock = z.object({
  op: z.literal("addBlock"),
  kind,
  name: blockName.optional().describe("Unique name in the diagram. Defaults to the service name."),
  properties: properties.optional(),
  position: position.optional(),
  near: blockRef.optional().describe("Places the block to the right of this block."),
});
const updateBlock = z.object({ op: z.literal("updateBlock"), block: blockRef, name: blockName.optional(), position: position.optional(), properties: properties.optional() });
const removeBlock = z.object({ op: z.literal("removeBlock"), block: blockRef });
const connect = z.object({ op: z.literal("connect"), from: blockRef, to: blockRef, label: singleLine("The label").optional().describe("Short verb, for example publishes or reads.") });
const disconnect = z.object({ op: z.literal("disconnect"), edge: z.string().optional(), from: blockRef.optional(), to: blockRef.optional() });
const layout = z.object({ op: z.literal("layout") });
const change = z.discriminatedUnion("op", [addBlock, updateBlock, removeBlock, connect, disconnect, layout]);

const toChange = (o: object): DiagramChange => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as unknown as DiagramChange;

const CONNECTIONS = `Allowed connections (source -> targets):\n${connectionRules()}`;

export function registerTools(server: McpServer, { client, webUrl }: ToolContext): void {
  const canvasUrl = (id: string): string => new URL(`/projects/${encodeURIComponent(id)}`, webUrl).href;

  async function applied(projectId: string, response: DiagramChangesResponse): Promise<string> {
    const terraform = await client.terraform(projectId).catch(() => null);
    return [
      response.results.map((r) => r.summary).join("\n"),
      "",
      diagramText(response.diagram),
      "",
      terraform ? warningsText(terraform.warnings) : "Couldn't read the generated Terraform.",
      "",
      `If the project is open at ${canvasUrl(projectId)}, the canvas already shows the changes.`,
    ].join("\n");
  }

  /** Where the person will confirm the deploy. A server that can't deploy only knows the clouds of the diagram. */
  async function deployTargets(projectId: string): Promise<string[]> {
    try {
      return targetLines(await client.deployStatus(projectId));
    } catch (err) {
      if (!(err instanceof BifrostError) || err.status !== 404) throw err;
      return runTargets("deploy", await client.getDiagram(projectId), []).map((cloud) => `${CLOUD_PROVIDERS[cloud].label}.`);
    }
  }

  async function edit(ref: string, changes: DiagramChange[]): Promise<string> {
    const p = await client.resolveProject(ref);
    return applied(p.id, await client.changeDiagram(p.id, changes));
  }

  server.registerTool(
    "get_catalog",
    {
      title: "Block catalog",
      description: "Lists every Bifrost block type of AWS and Google Cloud, which cloud it belongs to, what each one can connect to and which properties it takes (type, range and default). Call it before designing.",
      annotations: { readOnlyHint: true },
    },
    guarded(async () => fullCatalog()),
  );

  server.registerTool(
    "list_projects",
    { title: "Projects", description: "Lists the Bifrost projects with their ID, blocks, connections deployed resources and Google Cloud target.", annotations: { readOnlyHint: true } },
    guarded(async () => {
      const { root, projects } = await client.listProjects();
      if (!projects.length) return `No projects in ${root}. Create one with create_project.`;
      return [
        `Projects in ${root}:`,
        ...projects.map((p) => `- "${p.name}" id=${p.id}: ${p.blocks} blocks, ${p.connections} connections, ${p.cloud.resources} deployed resources${p.cloud.gcp ? ` (${gcpTargetText(p.cloud.gcp)})` : ""}${p.cloud.busy ? ", run in progress" : ""}`),
      ].join("\n");
    }),
  );

  server.registerTool(
    "list_templates",
    { title: "Templates", description: "Lists the architecture templates a project can be created from.", annotations: { readOnlyHint: true } },
    guarded(async () => {
      const { templates } = await client.listTemplates();
      if (!templates.length) return "No templates.";
      return ["Templates:", ...templates.map((t) => `- ${t.id}: "${t.name}", ${t.description} (${t.blocks} blocks: ${t.kinds.join(", ")})`)].join("\n");
    }),
  );

  server.registerTool(
    "create_project",
    {
      title: "Create project",
      description: "Creates an empty project or one copied from a template (list_templates), and returns its ID and the URL where the user sees it in the browser.",
      inputSchema: z.object({ name: singleLine("The project name").min(1).max(80).describe("Unique project name."), template: z.string().optional().describe("Template ID.") }),
    },
    guarded(async ({ name, template }) => {
      const created = await client.createProject(template ? { name, template } : { name });
      const diagram = await client.getDiagram(created.id);
      return [`Project "${created.name}" created with id=${created.id} in ${created.folder}.`, `Ask the user to open ${canvasUrl(created.id)} to watch it being drawn.`, "", diagramText(diagram)].join("\n");
    }),
  );

  server.registerTool(
    "get_diagram",
    { title: "Read diagram", description: "Returns a project's blocks (ID, type, name, position, changed properties) and connections.", inputSchema: z.object({ project }), annotations: { readOnlyHint: true } },
    guarded(async ({ project: ref }) => {
      const p = await client.resolveProject(ref);
      return diagramText(await client.getDiagram(p.id));
    }),
  );

  server.registerTool(
    "add_block",
    {
      title: "Add block",
      description: `Adds a block to the diagram. Without position, Bifrost places it next to the blocks you connect it to. Types: ${BLOCK_KINDS.join(", ")}.`,
      inputSchema: z.object({ project, kind, name: addBlock.shape.name, properties: properties.optional(), position: position.optional(), near: addBlock.shape.near }),
    },
    guarded(async ({ project: ref, ...rest }) => edit(ref, [toChange({ op: "addBlock" as const, ...rest })])),
  );

  server.registerTool(
    "update_block",
    {
      title: "Update block",
      description: "Renames, moves or changes the properties of a block. Properties are validated as in the inspector, and a change that breaks an existing connection is rejected with the reason.",
      inputSchema: z.object({ project, block: blockRef, name: blockName.optional(), position: position.optional(), properties: properties.optional() }),
    },
    guarded(async ({ project: ref, ...rest }) => edit(ref, [toChange({ op: "updateBlock" as const, ...rest })])),
  );

  server.registerTool(
    "remove_block",
    { title: "Remove block", description: "Removes a block and its connections.", inputSchema: z.object({ project, block: blockRef }), annotations: { destructiveHint: true } },
    guarded(async ({ project: ref, block }) => edit(ref, [{ op: "removeBlock", block }])),
  );

  server.registerTool(
    "connect_blocks",
    {
      title: "Connect blocks",
      description: `Draws an arrow from one block to another with the same rules as the canvas. If the cloud has no equivalent or the blocks are in different clouds, it's rejected with the reason and nothing is saved.\n${CONNECTIONS}`,
      inputSchema: z.object({ project, from: blockRef, to: blockRef, label: connect.shape.label }),
    },
    guarded(async ({ project: ref, ...rest }) => edit(ref, [toChange({ op: "connect" as const, ...rest })])),
  );

  server.registerTool(
    "disconnect_blocks",
    {
      title: "Disconnect blocks",
      description: "Removes a connection by its ID (edge), or every connection from from to to.",
      inputSchema: z.object({ project, edge: z.string().optional(), from: blockRef.optional(), to: blockRef.optional() }),
      annotations: { destructiveHint: true },
    },
    guarded(async ({ project: ref, ...rest }) => edit(ref, [toChange({ op: "disconnect" as const, ...rest })])),
  );

  server.registerTool(
    "apply_changes",
    {
      title: "Apply changes",
      description: `Applies a list of changes in order as one operation. If one fails, none is saved and the reply says which one and why. Best for drawing a whole architecture at once. Changes can refer by name to blocks added earlier in the same list. Operations: addBlock, updateBlock, removeBlock, connect, disconnect, layout.\n${CONNECTIONS}`,
      inputSchema: z.object({ project, changes: z.array(change).min(1).max(100) }),
    },
    guarded(async ({ project: ref, changes }) => edit(ref, changes.map(toChange))),
  );

  server.registerTool(
    "layout_diagram",
    { title: "Lay out diagram", description: "Arranges every block in layers from left to right following the arrows. Also moves blocks the user placed by hand.", inputSchema: z.object({ project }) },
    guarded(async ({ project: ref }) => edit(ref, [{ op: "layout" }])),
  );

  server.registerTool(
    "get_terraform",
    {
      title: "Read Terraform",
      description: "Returns the warnings of the Terraform generated for the saved diagram and, if asked, the content of its files.",
      inputSchema: z.object({ project, file: z.string().optional().describe("A file name, for example main.tf. Use all for every file. If missing, only lists files and warnings.") }),
      annotations: { readOnlyHint: true },
    },
    guarded(async ({ project: ref, file }) => {
      const p = await client.resolveProject(ref);
      const tf = await client.terraform(p.id);
      const lines = [warningsText(tf.warnings), "", `Files: ${tf.files.map((f) => `${f.name} (${f.content.split("\n").length} lines)`).join(", ")}.`];
      if (!file) return lines.join("\n");
      const chosen = file === "all" ? tf.files : tf.files.filter((f) => f.name === file);
      if (!chosen.length) throw new BifrostError(`No file named ${file}. Files: ${tf.files.map((f) => f.name).join(", ")}.`, 404);
      return [...lines, ...chosen.map((f) => `\n--- ${f.name} ---\n${f.content}`)].join("\n");
    }),
  );

  server.registerTool(
    "get_deploy_status",
    {
      title: "Deploy status",
      description: "Reads the project's deploy status: whether it is deployed, partially deployed or not deployed and what is missing, AWS and Google Cloud targets and accounts, recorded resources, the last known state of each block in the cloud, outputs and the last run with its steps. Read-only: it never starts a check of the cloud.",
      inputSchema: z.object({ project }),
      annotations: { readOnlyHint: true },
    },
    guarded(async ({ project: ref }) => {
      const p = await client.resolveProject(ref);
      const [status, diagram] = await Promise.all([client.deployStatus(p.id), client.getDiagram(p.id)]);
      return deployStatusText(status, diagram);
    }),
  );

  server.registerTool(
    "get_run_logs",
    {
      title: "Run logs",
      description: "Reads the log of a deploy or destroy run. Without runId it uses the latest. Read-only.",
      inputSchema: z.object({
        project,
        runId: z.string().optional(),
        step: z.enum(["prepare", "init", "validate", "plan", "review", "apply", "outputs", "keys"]).optional().describe("Only the lines of this step."),
        tail: z.number().int().min(1).max(2000).optional().describe("Last N lines, 200 by default."),
      }),
      annotations: { readOnlyHint: true },
    },
    guarded(async ({ project: ref, runId, step, tail }) => {
      const p = await client.resolveProject(ref);
      const { runs } = await client.runs(p.id);
      const run = runId ? runs.find((r) => r.id === runId) : [...runs].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
      if (!run) return runId ? `No run with ID ${runId}. Runs: ${runs.map((r) => r.id).join(", ") || "none"}.` : "This project has no runs yet.";
      const log = await client.runLog(p.id, run.id);
      const lines = log.lines.filter((l) => !step || l.step === step).slice(-(tail ?? 200));
      return [runText(run), "", lines.length ? logText(lines) : "No log lines."].join("\n");
    }),
  );

  server.registerTool(
    "request_deploy",
    {
      title: "Request deploy",
      description: "Doesn't deploy. Checks whether the diagram can be deployed and returns instructions for the user to press Deploy in Bifrost, because only a person can confirm that Bifrost touches AWS or Google Cloud.",
      inputSchema: z.object({ project }),
      annotations: { readOnlyHint: true },
    },
    guarded(async ({ project: ref }) => {
      const p = await client.resolveProject(ref);
      const tf = await client.terraform(p.id);
      const blockers = deployBlockers(tf.warnings);
      if (blockers.length) return [`"${p.name}" can't be deployed yet:`, ...blockers.map((w) => `- ${w.message}`), "Fix them and check again."].join("\n");
      const targets = await deployTargets(p.id);
      return [
        `"${p.name}" is ready to deploy. Bifrost doesn't deploy from here, because only a person can confirm that it touches a cloud.`,
        "It would touch:",
        ...targets.map((line) => `- ${line}`),
        `Tell the user to open ${canvasUrl(p.id)}, press Deploy in the top bar and confirm in the dialog the account and target of each cloud above.`,
        "Then you can follow the progress with get_deploy_status and get_run_logs.",
      ].join("\n");
    }),
  );
}

export const SERVER_INSTRUCTIONS = [
  "Bifrost draws AWS and Google Cloud architecture on a canvas, generates Terraform and deploys it only when a person confirms it in the app.",
  "Recommended flow: get_catalog, list_projects or create_project, apply_changes with every block and connection, then get_terraform to review warnings.",
  "Every change shows up live on the user's canvas if the project is open. The canvas rules apply: a connection that its cloud doesn't support, or between two clouds, is rejected with the reason.",
  "There is no tool to deploy, destroy or publish to GitHub. To deploy, use request_deploy and ask the user to press Deploy.",
].join("\n");
