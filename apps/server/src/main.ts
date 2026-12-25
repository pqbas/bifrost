import { Hono } from "hono";
import { logger } from "hono/logger";
import { API, type HealthResponse } from "@bifrost/shared";
import { loadConfig, type Config } from "./config.js";
import { diagramRoutes } from "./features/diagram/api/routes.js";
import { InMemoryDiagramFeed } from "./features/diagram/adapters/memory-feed.js";
import { projectRoutes } from "./features/projects/api.js";
import { importLegacyDiagram } from "./features/projects/service.js";
import { LegacyDiagramFile } from "./features/projects/storage.js";
import { templateRoutes } from "./features/templates/api.js";
import { NO_DEPLOYMENTS, NO_REPOS, type ProjectDeployments, type ProjectRepos } from "./features/projects/domain.js";
import { LinkedRepos } from "./features/github/adapters/linked-repos.js";
import type { TemplateCatalog } from "./features/templates/domain.js";
import { TemplateFolder } from "./features/templates/storage.js";
import { terraformRoutes } from "./features/artifacts/api/routes.js";
import { deployRoutes } from "./features/deploy/api/routes.js";
import { AwsCli } from "./features/deploy/adapters/aws-cli.js";
import { SimulatedAws, SimulatedTerraform } from "./features/deploy/adapters/simulated-cloud.js";
import { TerraformCli } from "./features/deploy/adapters/terraform-cli.js";
import { DeployStateFootprints } from "./features/deploy/adapters/project-deployments.js";
import { FileDeployWorkspace } from "./features/deploy/adapters/workspace.js";
import { WorkspaceDeployTargets } from "./features/deploy/adapters/deploy-targets.js";
import type { DeployWorkspace } from "./features/deploy/domain/ports.js";
import { DeployService } from "./features/deploy/services/deploy-service.js";
import { FileHandoffBundle } from "./features/handoff/adapters/file-store.js";
import { SystemFolderOpener } from "./features/handoff/adapters/folder-opener.js";
import { handoffRoutes, type HandoffAdapters } from "./features/handoff/api/routes.js";
import { FileRepoScaffold } from "./features/github/adapters/file-scaffold.js";
import { GhCli } from "./features/github/adapters/gh-cli.js";
import { GitCli } from "./features/github/adapters/git-cli.js";
import { SimulatedGitHub } from "./features/github/adapters/simulated-github.js";
import { githubRoutes } from "./features/github/api/routes.js";
import type { GitHubHost, GitRepo, RepoScaffold } from "./features/github/domain/ports.js";
import { ProjectLocks } from "./shared/project-locks.js";
import { agentObserver, agentRoutes } from "./features/agent/api.js";
import type { AgentInstall } from "./features/agent/domain.js";
import { AgentPresence } from "./features/agent/presence.js";
import { httpErrors } from "./http-errors.js";
import { accessGuard, accessRoutes } from "./features/access/api.js";
import { ApiAccess } from "./features/access/domain.js";
import { removeTokenFile, writeTokenFile } from "./features/access/token-file.js";
import { apiTokenFile } from "@bifrost/shared";
import type { UnitOfWork } from "./shared/uow.js";
import type { DiagramFeed } from "./features/diagram/domain/model.js";
import { FileUnitOfWork } from "./storage/uow.js";
import { ensureDataFormat } from "./storage/format.js";
import { systemRoutes, type SystemWiring } from "./features/system/api/routes.js";
import { PathToolProbe } from "./features/system/adapters/tool-probe.js";
import { ServerLifecycle } from "./features/system/services/lifecycle.js";
import { webRoutes, type WebFiles } from "./features/web/api.js";
import { APP_BUILD, APP_VERSION } from "./version.js";
import { existsSync } from "node:fs";
import { homedir } from "node:os";

const noTemplates: TemplateCatalog = { list: async () => [], get: async () => null };

interface AppOptions {
  log?: boolean;
  projectsRoot?: string;
  deploy?: DeployService;
  templates?: TemplateCatalog;
  deployments?: ProjectDeployments;
  repos?: ProjectRepos;
  handoff?: HandoffAdapters;
  github?: GitHubAdapters;
  diagramFeed?: DiagramFeed;
  agent?: AgentWiring;
  system?: SystemWiring;
  /** The built frontend, served by the packaged binary on every non-API path. */
  web?: WebFiles;
  access?: ApiAccess;
  locks?: ProjectLocks;
}

export interface AgentWiring {
  presence: AgentPresence;
  install: AgentInstall;
}

export interface GitHubAdapters {
  git: GitRepo;
  host: GitHubHost;
  scaffold?: RepoScaffold;
}

const defaultHandoffAdapters = (): HandoffAdapters => ({ files: new FileHandoffBundle(), opener: new SystemFolderOpener() });

export function createApp(uow: UnitOfWork, options: AppOptions = {}): Hono {
  const app = new Hono();
  if (options.log ?? true) app.use(logger(printWithoutTickets));
  if (options.access) {
    app.use("*", accessGuard(options.access));
    accessRoutes(app, options.access);
  }
  const agent = options.agent ?? { presence: new AgentPresence(), install: agentInstall(loadConfig({})) };
  app.use("/api/*", agentObserver(agent.presence, uow));
  app.get(API.health, (c) => c.json<HealthResponse>({ status: "ok", version: APP_VERSION, build: APP_BUILD }));
  systemRoutes(app, options.system ?? { packaged: false, bins: { terraform: "terraform", aws: "aws", gh: "gh" }, probe: new PathToolProbe(), busy: () => options.deploy?.isAnyBusy() ?? false });
  const templates = options.templates ?? noTemplates;
  projectRoutes(app, uow, options.projectsRoot ?? "", templates, options.deployments ?? NO_DEPLOYMENTS, options.repos ?? (options.github ? new LinkedRepos(options.github.git) : NO_REPOS));
  templateRoutes(app, templates);
  agentRoutes(app, agent.presence, agent.install);
  diagramRoutes(app, uow, options.diagramFeed ?? new InMemoryDiagramFeed());
  terraformRoutes(app, uow);
  handoffRoutes(app, uow, options.handoff ?? defaultHandoffAdapters());
  if (options.deploy) deployRoutes(app, options.deploy);
  if (options.github)
    githubRoutes(app, { uow, git: options.github.git, host: options.github.host, scaffold: options.github.scaffold ?? new FileRepoScaffold(), locks: options.locks ?? new ProjectLocks() });
  if (options.web) webRoutes(app, options.web, options.access);
  app.onError(httpErrors);
  return app;
}

export function agentInstall(config: Config): AgentInstall {
  return {
    bunBin: config.bunBin,
    mcpEntry: config.mcpEntry,
    mcpBin: config.mcpBin,
    entryFound: existsSync(config.mcpBin ?? config.mcpEntry),
    apiUrl: `http://127.0.0.1:${config.port}`,
    tokenFile: tokenFileOf(config, config.port),
    webUrl: config.webUrl,
    platform: process.platform,
    home: homedir(),
    appData: config.appData,
  };
}

const printWithoutTickets = (message: string, ...rest: string[]): void => console.log(message.replace(/([?&]ticket=)[^&\s]+/g, "$1…"), ...rest);

const tokenFileOf = (config: Config, port: number): string => config.tokenFile ?? apiTokenFile(config.supportDir, port);

function createAccess(config: Config, port: number): ApiAccess {
  const access = new ApiAccess({ port, extraOrigins: config.webUrl ? [config.webUrl] : [] });
  const file = tokenFileOf(config, port);
  writeTokenFile(file, access.revealToken());
  process.on("exit", () => removeTokenFile(file, access.revealToken()));
  return access;
}

async function importLegacy(uow: UnitOfWork, file: string): Promise<void> {
  try {
    const result = await importLegacyDiagram(uow, new LegacyDiagramFile(file));
    if (result.status !== "none") console.log(`legacy diagram ${file} ${result.status} as project "${result.project.name}" (${result.project.folder})`);
  } catch (err) {
    console.error(`legacy diagram ${file} was left untouched:`, err instanceof Error ? err.message : err);
  }
}

interface DeployWiring {
  deploy: DeployService;
  deployments: ProjectDeployments;
  killAll: () => void;
}

function createDeployService(config: Config, uow: UnitOfWork, workspace: DeployWorkspace, locks: ProjectLocks): DeployWiring {
  const wire = (deploy: DeployService, killAll: () => void): DeployWiring => ({
    deploy,
    deployments: new DeployStateFootprints(workspace, (id) => deploy.isBusy(id)),
    killAll,
  });
  if (config.simulatedCloud)
    return wire(new DeployService({ uow, workspace, locks, runner: new SimulatedTerraform(), aws: new SimulatedAws(), simulated: true }), () => undefined);
  const runner = new TerraformCli(config.terraformBin, config.terraformPluginCache);
  return wire(new DeployService({ uow, workspace, locks, runner, aws: new AwsCli(config.awsBin) }), () => runner.killAll());
}

function createGitHubAdapters(config: Config): GitHubAdapters {
  if (config.simulatedGitHub)
    return { git: new GitCli({ bin: config.gitBin }), host: new SimulatedGitHub({ root: config.simulatedGitHubDir, state: config.simulatedGitHub, gitBin: config.gitBin }) };
  const gh = new GhCli(config.ghBin);
  return { git: new GitCli({ bin: config.gitBin, credentialHelper: gh.credentialHelper }), host: gh };
}

function stopGracefully(deploy: DeployService, killAll: () => void): void {
  let stopping = false;
  const stop = (): void => {
    if (stopping) {
      killAll();
      process.exit(130);
    }
    stopping = true;
    console.log("stopping: waiting for running terraform operations to stop safely (press Ctrl+C again to force)");
    void deploy.shutdown().finally(() => process.exit(0));
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  process.on("exit", killAll);
}

export interface ServeOptions {
  /** Run by the packaged app: serves `web`, can drain for an update, skips the legacy import of a checkout. */
  packaged?: boolean;
  web?: WebFiles;
  templates?: TemplateCatalog;
  /** Listen on any free port when the configured one is taken (the packaged app records the real one). */
  portFallback?: boolean;
  /** Packaged only: the server drained and stopped listening; `restart` asks to start the installed version. */
  onDrained?: (restart: boolean) => void;
}

export interface RunningServer {
  url: URL;
  port: number;
}

const DRAIN_GRACE_MS = 300;

const placeholder = (): Response => new Response("bifrost is starting", { status: 503 });

function listen(port: number, fallback: boolean): ReturnType<typeof Bun.serve> {
  try {
    return Bun.serve({ fetch: placeholder, port, hostname: "127.0.0.1", idleTimeout: 0 });
  } catch (err) {
    if (!fallback || (err as NodeJS.ErrnoException).code !== "EADDRINUSE") throw err;
    return Bun.serve({ fetch: placeholder, port: 0, hostname: "127.0.0.1", idleTimeout: 0 });
  }
}

export async function startServer(config: Config, options: ServeOptions = {}): Promise<RunningServer> {
  const format = await ensureDataFormat(config.projectsDir, { appVersion: APP_VERSION });
  if (format.status === "migrated") console.log(`projects folder migrated from data format ${format.from} to ${format.format}; backup in ${format.backup}`);
  const workspace = new FileDeployWorkspace();
  const uow = new FileUnitOfWork(config.projectsDir, { deployTargets: new WorkspaceDeployTargets(workspace) });
  if (!options.packaged) await importLegacy(uow, config.legacyDiagramFile);
  const locks = new ProjectLocks();
  const { deploy, deployments, killAll } = createDeployService(config, uow, workspace, locks);
  stopGracefully(deploy, killAll);
  const server = listen(config.port, options.portFallback ?? false);
  const port = server.port ?? config.port;
  const onDrained = options.onDrained;
  const lifecycle = onDrained
    ? new ServerLifecycle({
        busy: () => locks.anyHeld(),
        stop: (restart) => setTimeout(() => void server.stop(true).finally(() => onDrained(restart)), DRAIN_GRACE_MS),
      })
    : undefined;
  const system: SystemWiring = {
    packaged: options.packaged ?? false,
    bins: { terraform: config.terraformBin, aws: config.awsBin, gh: config.ghBin },
    probe: new PathToolProbe({ rescanPathOnRefresh: options.packaged ?? false }),
    busy: () => locks.anyHeld(),
    ...(lifecycle ? { lifecycle } : {}),
  };
  const access = createAccess(config, port);
  const app = createApp(uow, {
    access,
    locks,
    log: !options.packaged,
    projectsRoot: config.projectsDir,
    deploy,
    deployments,
    templates: options.templates ?? new TemplateFolder(config.templatesDir),
    github: createGitHubAdapters(config),
    agent: { presence: new AgentPresence(), install: agentInstall({ ...config, port }) },
    system,
    ...(options.web ? { web: options.web } : {}),
  });
  server.reload({ fetch: app.fetch });
  const cloud = config.simulatedCloud ? "simulated cloud, nothing reaches AWS" : `terraform: ${config.terraformBin}`;
  const github = config.simulatedGitHub ? `simulated GitHub in ${config.simulatedGitHubDir}` : `gh: ${config.ghBin}`;
  console.log(`bifrost server ${APP_VERSION} (${APP_BUILD}, bun ${Bun.version}) on ${server.url.href} (projects: ${config.projectsDir}, ${cloud}, ${github})`);
  return { url: server.url, port };
}

if (import.meta.main) {
  await startServer(loadConfig());
}
