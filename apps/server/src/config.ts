import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { whichTool } from "./features/system/adapters/tool-path.js";
import { gcloudStateOf, type GcloudState } from "./features/deploy/google/adapters/simulated.js";
import { SQL_PASSWORD_FAILURES, type SqlPasswordFailure } from "./features/deploy/google/adapters/simulated-cloud-sql.js";
import { COPY_KINDS, type CopyKind } from "./features/deploy/google/adapters/password-copies.js";
import { bifrostSupportDir, CLOUD_IDS, type CloudProvider, type GhState } from "@bifrost/shared";

export interface Config {
  port: number;
  projectsDir: string;
  templatesDir: string;
  legacyDiagramFile: string;
  simulatedCloud: boolean;
  terraformBin: string;
  awsBin: string;
  gcloudBin: string;
  simulatedGcloud: GcloudState;
  /** Text file with the state of the simulated Google login, read again on every check. */
  simulatedGcloudFile: string | null;
  /** Clouds where the simulated `keys` step fails. */
  simulatedKeysFail: CloudProvider[];
  simulatedSqlPasswordFail: SqlPasswordFailure | null;
  simulatedSqlFile: string | null;
  simulatedCleanupFail: CopyKind[];
  simulatedCloudFile: string;
  cloudCheckSeconds: number;
  terraformPluginCache: string;
  gitBin: string;
  ghBin: string;
  simulatedGitHub: GhState | null;
  simulatedGitHubDir: string;
  bunBin: string;
  mcpEntry: string;
  /** Packaged app only: the stable `bifrost` binary (through the Current symlink) that `bifrost mcp` runs. */
  mcpBin: string | null;
  webUrl: string | null;
  supportDir: string;
  tokenFile: string | null;
  appData: string | null;
  keysDir: string;
}

const SIMULATED_GITHUB_STATES: Record<string, GhState> = { "1": "ready", ready: "ready", missing: "missing", "logged-out": "logged-out" };

const expandHome = (path: string): string => (path === "~" || path.startsWith("~/") ? join(homedir(), path.slice(1)) : path);

function listOf<T extends string>(known: readonly T[], value: string | undefined): T[] {
  const wanted = (value ?? "").split(",").map((v) => v.trim());
  return known.filter((k) => wanted.includes(k));
}

const optionalFile = (value: string | undefined): string | null => (value?.trim() ? resolve(expandHome(value.trim())) : null);

const CHECK_SECONDS_DEFAULT = 300;
const CHECK_SECONDS_MAX = 86_400;

function cloudCheckSeconds(value: string | undefined): number {
  const written = value?.trim();
  if (!written) return CHECK_SECONDS_DEFAULT;
  const seconds = /^\d+$/.test(written) ? Number(written) : 0;
  if (seconds < 1 || seconds > CHECK_SECONDS_MAX) throw new Error(`BIFROST_CLOUD_CHECK_SECONDS must be a whole number from 1 to ${CHECK_SECONDS_MAX}, got ${value}`);
  return seconds;
}

function webUrl(value: string | undefined): string | null {
  if (!value?.trim()) return null;
  try {
    return new URL(value.trim()).origin;
  } catch {
    throw new Error(`BIFROST_WEB_URL must be a URL, got ${value}`);
  }
}

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const port = Number(env.BIFROST_PORT ?? 4000);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new Error(`BIFROST_PORT must be a valid port, got ${env.BIFROST_PORT}`);
  const projectsDir = resolve(expandHome(env.BIFROST_PROJECTS_DIR || "~/bifrost"));
  const supportDir = resolve(expandHome(bifrostSupportDir({ env, platform: process.platform, home: homedir() })));
  const legacyDataDir = env.BIFROST_DATA_DIR ?? resolve(import.meta.dir, "../data");
  return {
    port,
    projectsDir,
    templatesDir: resolve(expandHome(env.BIFROST_TEMPLATES_DIR || resolve(import.meta.dir, "../../../examples/architectures"))),
    legacyDiagramFile: resolve(legacyDataDir, "diagram.json"),
    simulatedCloud: env.BIFROST_SIMULATED_CLOUD === "1",
    terraformBin: env.BIFROST_TERRAFORM_BIN || (whichTool("terraform") ? "terraform" : whichTool("tofu") ? "tofu" : "terraform"),
    awsBin: env.BIFROST_AWS_BIN || "aws",
    gcloudBin: env.BIFROST_GCLOUD_BIN || "gcloud",
    simulatedGcloud: gcloudStateOf(env.BIFROST_SIMULATED_GCLOUD),
    simulatedGcloudFile: optionalFile(env.BIFROST_SIMULATED_GCLOUD_FILE),
    simulatedKeysFail: listOf(CLOUD_IDS, env.BIFROST_SIMULATED_KEYS_FAIL),
    simulatedSqlPasswordFail: SQL_PASSWORD_FAILURES.find((f) => f === env.BIFROST_SIMULATED_SQL_PASSWORD_FAIL?.trim()) ?? null,
    simulatedSqlFile: optionalFile(env.BIFROST_SIMULATED_SQL_FILE),
    simulatedCloudFile: optionalFile(env.BIFROST_SIMULATED_CLOUD_FILE) ?? join(projectsDir, ".simulated-cloud.json"),
    cloudCheckSeconds: cloudCheckSeconds(env.BIFROST_CLOUD_CHECK_SECONDS),
    simulatedCleanupFail: listOf(COPY_KINDS, env.BIFROST_SIMULATED_CLEANUP_FAIL),
    terraformPluginCache: resolve(expandHome(env.TF_PLUGIN_CACHE_DIR || "~/.terraform.d/plugin-cache")),
    gitBin: env.BIFROST_GIT_BIN || "git",
    ghBin: env.BIFROST_GH_BIN || "gh",
    simulatedGitHub: SIMULATED_GITHUB_STATES[env.BIFROST_SIMULATED_GITHUB ?? ""] ?? null,
    simulatedGitHubDir: resolve(expandHome(env.BIFROST_SIMULATED_GITHUB_DIR || join(projectsDir, ".simulated-github"))),
    bunBin: env.BIFROST_BUN_BIN || whichTool("bun") || process.execPath,
    mcpEntry: resolve(expandHome(env.BIFROST_MCP_ENTRY || resolve(import.meta.dir, "../../mcp/src/main.ts"))),
    mcpBin: env.BIFROST_MCP_BIN?.trim() ? resolve(expandHome(env.BIFROST_MCP_BIN.trim())) : null,
    webUrl: webUrl(env.BIFROST_WEB_URL),
    supportDir,
    tokenFile: env.BIFROST_TOKEN_FILE?.trim() ? resolve(expandHome(env.BIFROST_TOKEN_FILE.trim())) : null,
    appData: env.APPDATA?.trim() || null,
    keysDir: join(supportDir, "keys"),
  };
}
