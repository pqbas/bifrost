import { AGENT_SERVER_NAME, type AgentLaunch } from "@bifrost/shared";

export interface AgentInstall {
  bunBin: string;
  mcpEntry: string;
  /** Set when packaged: the installed `bifrost` binary, reached through the Current symlink so updates keep the command valid. */
  mcpBin?: string | null;
  entryFound: boolean;
  apiUrl: string;
  webUrl: string | null;
  tokenFile?: string;
  platform: NodeJS.Platform;
  home: string;
  appData: string | null;
}

export const DEFAULT_WEB_URL = "http://127.0.0.1:5173";

export interface AgentSetup extends AgentLaunch {
  serverName: string;
  entryPath: string;
  entryFound: boolean;
  autoStart: boolean;
  claudeCodeCommand: string;
  desktopConfig: string;
  desktopConfigPath: string | null;
}

export interface AgentSession {
  id: string;
  client: string | null;
  connectedAt: Date;
  lastSeenAt: Date;
}

export interface AgentAction {
  kind: ActionKind;
  summary: string;
  projectId: string | null;
  projectName: string | null;
  at: Date;
}

export interface AgentStatus {
  now: Date;
  activeWindowMs: number;
  sessions: (AgentSession & { active: boolean })[];
  lastAction: AgentAction | null;
}

const SAFE_SHELL_WORD = /^[A-Za-z0-9_@%+=:,./-]+$/;

export function shellQuote(word: string, platform: NodeJS.Platform): string {
  if (SAFE_SHELL_WORD.test(word)) return word;
  if (platform === "win32") return `"${word.replaceAll('"', '\\"')}"`;
  return `'${word.replaceAll("'", `'\\''`)}'`;
}

export function claudeCodeCommand(launch: AgentLaunch, platform: NodeJS.Platform): string {
  const q = (word: string): string => shellQuote(word, platform);
  const env = Object.entries(launch.env).map(([key, value]) => `-e ${q(`${key}=${value}`)}`);
  return ["claude mcp add", AGENT_SERVER_NAME, "--scope user", ...env, "--", q(launch.command), ...launch.args.map(q)].join(" ");
}

export const desktopConfig = (launch: AgentLaunch): string =>
  JSON.stringify({ mcpServers: { [AGENT_SERVER_NAME]: { command: launch.command, args: launch.args, env: launch.env } } }, null, 2);

export function desktopConfigPath(install: Pick<AgentInstall, "platform" | "home" | "appData">): string | null {
  if (install.platform === "darwin") return `${install.home}/Library/Application Support/Claude/claude_desktop_config.json`;
  if (install.platform === "win32") return `${install.appData ?? `${install.home}\\AppData\\Roaming`}\\Claude\\claude_desktop_config.json`;
  return null;
}

const LOCAL_HOST = /^(127\.0\.0\.1|localhost|\[::1\]):(\d{1,5})$/;

export function webUrlFromHost(host: string | undefined, apiUrl: string): string | null {
  const match = host ? LOCAL_HOST.exec(host) : null;
  if (!match) return null;
  if (match[2] === new URL(apiUrl).port) return null;
  return `http://${host}`;
}

export function buildSetup(install: AgentInstall, requestHost: string | undefined): AgentSetup {
  const launch: AgentLaunch = install.mcpBin
    ? { command: install.mcpBin, args: ["mcp"], env: {} }
    : {
        command: install.bunBin,
        args: [install.mcpEntry],
        env: {
          BIFROST_URL: install.apiUrl,
          BIFROST_WEB_URL: install.webUrl ?? webUrlFromHost(requestHost, install.apiUrl) ?? DEFAULT_WEB_URL,
          ...(install.tokenFile ? { BIFROST_TOKEN_FILE: install.tokenFile } : {}),
        },
      };
  return {
    ...launch,
    serverName: AGENT_SERVER_NAME,
    entryPath: install.mcpBin ?? install.mcpEntry,
    entryFound: install.entryFound,
    autoStart: Boolean(install.mcpBin),
    claudeCodeCommand: claudeCodeCommand(launch, install.platform),
    desktopConfig: desktopConfig(launch),
    desktopConfigPath: desktopConfigPath(install),
  };
}

export interface ObservedRequest {
  method: string;
  path: string;
  status: number;
  body: unknown;
}

export type ActionKind = "write" | "read";

export interface ActionDraft {
  summary: string;
  projectId: string | null;
  kind: ActionKind;
}

export const READ_HIDES_WRITE_MS = 30_000;

export const replacesLastAction = (draft: Pick<ActionDraft, "kind">, last: AgentAction | null, now: Date): boolean =>
  draft.kind === "write" || !last || last.kind === "read" || now.getTime() - last.at.getTime() > READ_HIDES_WRITE_MS;

const PROJECT_PATH = /^\/api\/projects\/([^/]+)(\/.*)?$/;
const MAX_LISTED_CHANGES = 2;

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const stripId = (summary: string): string => summary.replace(/\s*\([^()]*\)\.?$/, "").replace(/\.$/, "");

function changesSummary(body: unknown): string {
  const results = isRec(body) && Array.isArray(body.results) ? body.results : [];
  const lines = results.flatMap((r) => (isRec(r) && typeof r.summary === "string" ? [stripId(r.summary)] : []));
  if (!lines.length) return "Applied changes to the diagram";
  const listed = lines.slice(0, MAX_LISTED_CHANGES).join(", ");
  const rest = lines.length - MAX_LISTED_CHANGES;
  return rest > 0 ? `${listed} and ${rest} more change${rest > 1 ? "s" : ""}` : listed;
}

const errorOf = (body: unknown): string => (isRec(body) && typeof body.error === "string" ? body.error : "no details");

export function describeAgentRequest(req: ObservedRequest): ActionDraft | null {
  const ok = req.status >= 200 && req.status < 300;
  if (req.method === "POST" && req.path === "/api/projects") {
    if (!ok) return { summary: `Tried to create a project and Bifrost rejected it: ${errorOf(req.body)}`, projectId: null, kind: "write" };
    return isRec(req.body) && typeof req.body.id === "string" ? { summary: "Created the project", projectId: req.body.id, kind: "write" } : null;
  }
  const match = PROJECT_PATH.exec(req.path);
  if (!match?.[1]) return null;
  const projectId = decodeURIComponent(match[1]);
  const rest = match[2] ?? "";
  if (req.method === "POST" && rest === "/diagram/changes") {
    if (!ok) return { summary: `Tried a change and Bifrost rejected it: ${errorOf(req.body)}`, projectId, kind: "write" };
    return { summary: changesSummary(req.body), projectId, kind: "write" };
  }
  if (!ok || req.method !== "GET") return null;
  if (rest === "/diagram") return { summary: "Read the diagram", projectId, kind: "read" };
  if (rest === "/terraform") return { summary: "Reviewed the generated Terraform", projectId, kind: "read" };
  if (rest.startsWith("/deploy")) return { summary: "Checked the deploy status", projectId, kind: "read" };
  return null;
}
