import { Hono } from "hono";
import { logger } from "hono/logger";
import { API, cloudsOfDiagram, type CloudProvider, type HealthResponse } from "@bifrost/shared";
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
import { AwsCli, AwsCliSecrets } from "./features/deploy/aws/adapters/aws-cli.js";
import { serviceKeyRoutes } from "./features/service-keys/api/routes.js";
import { EnvFileKeyStore } from "./features/service-keys/adapters/env-file-store.js";
import type { ServiceKeyStore } from "./features/service-keys/domain/model.js";
import { GcloudCli, GcloudSecrets } from "./features/deploy/google/adapters/gcloud-cli.js";
import { SimulatedAws, simulatedAwsSecrets } from "./features/deploy/aws/adapters/simulated.js";
import { simulatedBillingFailures } from "./features/deploy/google/adapters/simulated-billing.js";
import { SimulatedGoogle, simulatedGoogleSecrets, simulatedSqlPasswords } from "./features/deploy/google/adapters/simulated.js";
import { SimulatedCloud } from "./features/deploy/adapters/simulated-cloud.js";
import { simulatedOwnership } from "./features/deploy/adoption/adapters/simulated-ownership.js";
import { AwsOwnership } from "./features/deploy/aws/adapters/aws-ownership.js";
import { AwsReader } from "./features/deploy/aws/adapters/aws-reader.js";
import { simulatedReaders } from "./features/deploy/check/adapters/simulated-reader.js";
import { SimulatedTrackedState } from "./features/deploy/check/adapters/simulated-state.js";
import { TerraformDrift } from "./features/deploy/check/adapters/terraform-drift.js";
import { TerraformTrackedState } from "./features/deploy/check/adapters/terraform-state.js";
import { GoogleOwnership } from "./features/deploy/google/adapters/google-ownership.js";
import { GoogleReader } from "./features/deploy/google/adapters/google-reader.js";
import { SimulatedTerraform } from "./features/deploy/adapters/simulated-terraform.js";
import { GoogleCloudSqlPasswords } from "./features/deploy/google/adapters/google-cloud-sql.js";
import { FilePasswordCopies, removeCopyExcept, simulatedCopies, terraformCopies } from "./features/deploy/google/adapters/password-copies.js";
import { SimulatedSqlStore } from "./features/deploy/google/adapters/simulated-cloud-sql.js";
import { TerraformCli } from "./features/deploy/adapters/terraform-cli.js";
import { DeployStateFootprints } from "./features/deploy/adapters/project-deployments.js";
import { FileDeployWorkspace } from "./features/deploy/adapters/workspace.js";
import { WorkspaceDeployTargets } from "./features/deploy/adapters/deploy-targets.js";
import type { RecordedState } from "./features/deploy/check/domain/ports.js";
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
import { createServerLog, type ServerLog } from "./log/server-log.js";
import { webCrashRoutes } from "./features/web-crashes/api.js";
import { accessGuard, accessRoutes } from "./features/access/api.js";
import { ApiAccess } from "./features/access/domain.js";
import { removeTokenFile, writeTokenFile } from "./features/access/token-file.js";
import { apiTokenFile } from "@bifrost/shared";
import type { UnitOfWork } from "./shared/uow.js";
import { newDiagramIfMissing } from "./shared/diagram.js";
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
  serverLog?: ServerLog;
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
  keys?: ServiceKeyStore;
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

const defaultHandoffAdapters = (log: ServerLog): HandoffAdapters => ({ files: new FileHandoffBundle(log), opener: new SystemFolderOpener() });

export function createApp(uow: UnitOfWork, options: AppOptions = {}): Hono {
  const app = new Hono();
  const serverLog = options.serverLog ?? createServerLog({ token: () => options.access?.revealToken() ?? "", savedKeys: () => options.keys?.savedValues() ?? [] });
  if (options.log ?? true) app.use(logger(printWithoutTickets));
  if (options.access) {
    app.use("*", accessGuard(options.access));
    accessRoutes(app, options.access);
  }
  const agent = options.agent ?? { presence: new AgentPresence(), install: agentInstall(loadConfig({})) };
  app.use("/api/*", agentObserver(agent.presence, uow));
  app.get(API.health, (c) => c.json<HealthResponse>({ status: "ok", version: APP_VERSION, build: APP_BUILD }));
  const system = options.system ?? { packaged: false, bins: { terraform: "terraform", aws: "aws", gcloud: "gcloud", gh: "gh" }, probe: new PathToolProbe(), busy: () => options.deploy?.isAnyBusy() ?? false };
  systemRoutes(app, system, (id) => options.deploy?.cloudsInUse(id) ?? drawnClouds(uow, id));
  const templates = options.templates ?? noTemplates;
  if (options.keys) serviceKeyRoutes(app, uow, options.keys);
  projectRoutes(app, uow, options.projectsRoot ?? "", templates, options.deployments ?? NO_DEPLOYMENTS, options.repos ?? (options.github ? new LinkedRepos(options.github.git) : NO_REPOS));
  templateRoutes(app, templates);
  webCrashRoutes(app, serverLog);
  agentRoutes(app, agent.presence, agent.install);
  diagramRoutes(app, uow, options.diagramFeed ?? new InMemoryDiagramFeed(), options.keys);
  terraformRoutes(app, uow, options.keys);
  handoffRoutes(app, uow, options.handoff ?? defaultHandoffAdapters(serverLog));
  if (options.deploy) deployRoutes(app, options.deploy);
  if (options.github)
    githubRoutes(app, { uow, git: options.github.git, host: options.github.host, scaffold: options.github.scaffold ?? new FileRepoScaffold(), locks: options.locks ?? new ProjectLocks() });
  if (options.web) webRoutes(app, options.web, options.access);
  app.onError(httpErrors(serverLog));
  return app;
}

const drawnClouds = (uow: UnitOfWork, projectId: string): Promise<CloudProvider[]> =>
  uow.run(async (tx) => {
    await tx.projects.get(projectId);
    return cloudsOfDiagram(await tx.diagrams.get(projectId).catch(newDiagramIfMissing));
  });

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

function createDeployService(config: Config, uow: UnitOfWork, workspace: DeployWorkspace, locks: ProjectLocks, keys: ServiceKeyStore, log: ServerLog): DeployWiring {
  const wire = (deploy: DeployService, state: RecordedState, killAll: () => void): DeployWiring => ({
    deploy,
    deployments: new DeployStateFootprints(workspace, (id) => deploy.isBusy(id), {
      lastRun: (project) => deploy.lastRunOf(project),
      sync: (project, diagram) => deploy.syncOf(project, diagram),
      stack: (project, diagram) => deploy.stackOf(project, diagram),
      withoutChecks: (id, work) => deploy.withoutChecks(id, work),
    }, state),
    killAll,
  });
  if (config.simulatedCloud) {
    const state = new SimulatedTrackedState();
    const cloud = new SimulatedCloud(config.simulatedCloudFile);
    const google = new SimulatedGoogle({ state: config.simulatedGcloud, stateFile: config.simulatedGcloudFile, binary: config.gcloudBin, cloud });
    const sqlStore = new SimulatedSqlStore(config.simulatedSqlFile);
    return wire(
      new DeployService({
        uow,
        workspace,
        locks,
        keys,
        secrets: simulatedAwsSecrets(config.simulatedKeysFail),
        googleSecrets: simulatedGoogleSecrets(config.simulatedKeysFail),
        sqlPasswords: simulatedSqlPasswords(sqlStore, config.simulatedKeysFail, config.simulatedSqlPasswordFail),
        passwordCopies: new FilePasswordCopies(simulatedCopies, removeCopyExcept(config.simulatedCleanupFail)),
        runner: new SimulatedTerraform(undefined, sqlStore, cloud, simulatedBillingFailures(cloud)),
        aws: new SimulatedAws(),
        google,
        cloudReaders: simulatedReaders(cloud, google, { aws: config.awsBin, gcloud: config.gcloudBin }),
        trackedState: state,
        recordedState: state,
        ownership: simulatedOwnership(cloud),
        checkSeconds: config.cloudCheckSeconds,
        log,
        simulated: true,
      }),
      state,
      () => undefined,
    );
  }
  const state = new TerraformTrackedState();
  const runner = new TerraformCli(config.terraformBin, config.terraformPluginCache);
  const drift = new TerraformDrift(runner);
  const google = new GcloudCli(config.gcloudBin);
  return wire(
    new DeployService({
      uow,
      workspace,
      locks,
      keys,
      secrets: new AwsCliSecrets(config.awsBin),
      googleSecrets: new GcloudSecrets(config.gcloudBin),
      sqlPasswords: new GoogleCloudSqlPasswords(config.gcloudBin),
      passwordCopies: new FilePasswordCopies(terraformCopies),
      runner,
      aws: new AwsCli(config.awsBin),
      google,
      cloudReaders: { aws: new AwsReader(config.awsBin, drift), gcp: new GoogleReader(config.gcloudBin, google, drift) },
      trackedState: state,
      recordedState: state,
      ownership: { aws: new AwsOwnership(config.awsBin), gcp: new GoogleOwnership(config.gcloudBin, google) },
      checkSeconds: config.cloudCheckSeconds,
      log,
    }),
    state,
    () => runner.killAll(),
  );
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
  const keys = new EnvFileKeyStore(config.keysDir);
  let access: ApiAccess | undefined;
  const serverLog = createServerLog({ token: () => access?.revealToken() ?? "", savedKeys: () => keys.savedValues() });
  const workspace = new FileDeployWorkspace(serverLog);
  const uow = new FileUnitOfWork(config.projectsDir, { deployTargets: new WorkspaceDeployTargets(workspace, serverLog), log: serverLog });
  if (!options.packaged) await importLegacy(uow, config.legacyDiagramFile);
  const locks = new ProjectLocks();
  const { deploy, deployments, killAll } = createDeployService(config, uow, workspace, locks, keys, serverLog);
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
    bins: { terraform: config.terraformBin, aws: config.awsBin, gcloud: config.gcloudBin, gh: config.ghBin },
    probe: new PathToolProbe({ rescanPathOnRefresh: options.packaged ?? false }),
    busy: () => locks.anyHeld(),
    ...(lifecycle ? { lifecycle } : {}),
  };
  access = createAccess(config, port);
  const app = createApp(uow, {
    access,
    locks,
    log: !options.packaged,
    serverLog,
    projectsRoot: config.projectsDir,
    deploy,
    deployments,
    templates: options.templates ?? new TemplateFolder(config.templatesDir),
    github: createGitHubAdapters(config),
    agent: { presence: new AgentPresence(), install: agentInstall({ ...config, port }) },
    system,
    keys,
    ...(options.web ? { web: options.web } : {}),
  });
  server.reload({ fetch: app.fetch });
  const cloud = config.simulatedCloud ? "simulated cloud, nothing reaches AWS or Google Cloud" : `terraform: ${config.terraformBin}`;
  const github = config.simulatedGitHub ? `simulated GitHub in ${config.simulatedGitHubDir}` : `gh: ${config.ghBin}`;
  console.log(`bifrost server ${APP_VERSION} (${APP_BUILD}, bun ${Bun.version}) on ${server.url.href} (projects: ${config.projectsDir}, ${cloud}, ${github}, API keys: ${config.keysDir})`);
  return { url: server.url, port };
}

if (import.meta.main) {
  await startServer(loadConfig());
}
