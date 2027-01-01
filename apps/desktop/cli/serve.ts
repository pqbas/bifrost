import { TemplateFiles, VERSION_ID, loadConfig, startServer, widenPath, type WebFiles } from "@bifrost/server";
import { DEFAULT_APP_PORT, type AppPaths } from "./paths.js";
import { START_FAILURE } from "./control.js";
import { acquireLock, releaseRuntime, spawnServer, writeRuntime } from "./runtime.js";

export interface Embedded {
  webFiles: WebFiles;
  templateFiles: Record<string, string>;
}

/** `bifrost serve`: the background server of the packaged app. Exits 0 at once when another one holds the lock. */
export async function serve(paths: AppPaths, embedded: Embedded): Promise<void> {
  await widenPath(process.env, { force: true });
  if (!acquireLock(paths)) {
    console.error(`bifrost: another server already serves these projects (${paths.lockFile}); nothing to do`);
    process.exit(0);
  }
  process.on("exit", () => releaseRuntime(paths));
  process.env.BIFROST_PORT ||= String(DEFAULT_APP_PORT);
  process.env.BIFROST_MCP_BIN ||= paths.currentBin;
  process.env.BIFROST_APP_SUPPORT_DIR = paths.support;
  try {
    const config = loadConfig();
    const running = await startServer(config, {
      packaged: true,
      web: embedded.webFiles,
      templates: new TemplateFiles(embedded.templateFiles),
      portFallback: true,
      onDrained: (restart) => {
        releaseRuntime(paths);
        if (restart) spawnServer(paths, paths.currentBin);
        console.log(`bifrost ${VERSION_ID} drained${restart ? ", handing over to the installed version" : ""}`);
        process.exit(0);
      },
    });
    const url = running.url.href.replace(/\/$/, "");
    writeRuntime(paths, { pid: process.pid, port: running.port, url, versionId: VERSION_ID, startedAt: new Date().toISOString() });
  } catch (err) {
    console.error(`${START_FAILURE} ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
