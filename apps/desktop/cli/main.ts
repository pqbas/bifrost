import { loadConfig as loadMcpConfig, runMcp } from "@bifrost/mcp";
import { APP_BUILD, APP_VERSION, VERSION_ID, checkConfiguredTools, loadConfig, widenPath } from "@bifrost/server";
import { installStepText } from "@bifrost/shared";
import { ensureServer, findRunning, requestDrain } from "./control.js";
import { installVersion } from "./install.js";
import { appPaths, tokenFileFor } from "./paths.js";
import { serve, type Embedded } from "./serve.js";

const HELP = `bifrost ${APP_VERSION} (${APP_BUILD})

Usage: bifrost <command>

  serve      Runs the server (the app and bifrost mcp start it; no need to run it by hand)
  mcp        MCP server over stdio for Claude; starts Bifrost if it isn't running
  app-start  Installs this version and returns the server URL (used by Bifrost.app)
  status     Shows the running server
  stop       Stops the server once no deploys are running
  doctor     Checks terraform (or tofu), aws, gcloud and gh
  version    Shows the version
`;

export async function runCli(argv: string[], embedded: Embedded): Promise<void> {
  try {
    await main(argv, embedded);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}

const print = (value: unknown): void => console.log(JSON.stringify(value));

export async function main(argv: string[], embedded: Embedded): Promise<void> {
  const paths = appPaths();
  const [command = "help"] = argv;
  switch (command) {
    case "serve":
      return serve(paths, embedded);
    case "app-start": {
      const running = await findRunning(paths);
      const install = await installVersion(paths, process.execPath, VERSION_ID, running ? [running.versionId] : []);
      const result = await ensureServer({ paths, versionId: VERSION_ID, exact: true });
      return print({ ...result, installed: install.versionId, removed: install.removed });
    }
    case "mcp": {
      const explicit = process.env.BIFROST_URL?.trim();
      const url = explicit || (await ensureServer({ paths, versionId: VERSION_ID, exact: false })).url;
      return runMcp(loadMcpConfig({ ...process.env, BIFROST_URL: url, BIFROST_WEB_URL: process.env.BIFROST_WEB_URL || url, BIFROST_TOKEN_FILE: tokenFileFor(paths, url) }));
    }
    case "status": {
      const running = await findRunning(paths);
      return print(running ? { running: true, ...running } : { running: false, support: paths.support });
    }
    case "stop": {
      const running = await findRunning(paths);
      if (!running) return print({ running: false });
      const ok = await requestDrain(paths, running.url, false);
      return print({ running: true, stopping: ok, busy: running.info.busy });
    }
    case "doctor": {
      await widenPath();
      const config = loadConfig();
      const tools = await checkConfiguredTools(config);
      for (const t of tools) {
        console.log(`${t.found ? "✓" : t.required ? "✗" : "·"} ${t.label}: ${t.found ? `${t.found.path} (${t.found.version ?? "unknown version"})` : `not found. ${t.install.map(installStepText).join("; ")}`}`);
      }
      if (tools.some((t) => t.required && !t.found)) process.exitCode = 1;
      return;
    }
    case "version":
    case "--version":
    case "-v":
      return console.log(VERSION_ID);
    case "help":
    case "--help":
    case "-h":
      return void process.stdout.write(HELP);
    default:
      process.stderr.write(`unknown command: ${command}\n\n${HELP}`);
      process.exitCode = 2;
  }
}
