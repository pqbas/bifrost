import type { Config } from "./config.js";
import { PathToolProbe } from "./features/system/adapters/tool-probe.js";
import { checkTools, toolSpecs, type ToolStatus } from "./features/system/domain/tools.js";

export { loadConfig, type Config } from "./config.js";
export { startServer, type RunningServer, type ServeOptions } from "./main.js";
export { TemplateFiles } from "./features/templates/storage.js";
export type { WebFiles } from "./features/web/api.js";
export { widenPath } from "./features/system/adapters/tool-path.js";
export { APP_BUILD, APP_VERSION, VERSION_ID } from "./version.js";
export type { ToolStatus } from "./features/system/domain/tools.js";

export function checkConfiguredTools(config: Config): Promise<ToolStatus[]> {
  return checkTools(toolSpecs({ terraform: config.terraformBin, aws: config.awsBin, gcloud: config.gcloudBin, gh: config.ghBin }), new PathToolProbe());
}
