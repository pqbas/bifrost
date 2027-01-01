import type { Hono } from "hono";
import { SYSTEM_API, SYSTEM_CONTROL_HEADER, type CloudProvider, type DrainRequest, type SystemInfoResponse, type ToolsResponse } from "@bifrost/shared";
import { Conflict, InvalidInput } from "../../../shared/errors.js";
import { APP_BUILD, APP_VERSION, VERSION_ID } from "../../../version.js";
import { checkTools, toolSpecs, type ToolBins, type ToolProbe, type ToolStatus } from "../domain/tools.js";
import type { ServerLifecycle } from "../services/lifecycle.js";

export interface SystemWiring {
  packaged: boolean;
  bins: ToolBins;
  probe: ToolProbe;
  busy: () => boolean;
  /** Only a server that owns its process (the packaged one) can drain. */
  lifecycle?: ServerLifecycle;
}

const toToolOut = (t: ToolStatus): ToolsResponse["tools"][number] => ({
  id: t.id,
  label: t.label,
  found: t.found !== null,
  path: t.found?.path ?? null,
  version: t.found?.version ?? null,
  required: t.required,
  purpose: t.purpose,
  install: t.install,
});

/** Clouds of a project, or NotFound when it doesn't exist. */
export type ProjectClouds = (projectId: string) => Promise<readonly CloudProvider[]>;

export function systemRoutes(app: Hono, system: SystemWiring, cloudsOf: ProjectClouds): void {
  app.get(SYSTEM_API.info, (c) =>
    c.json<SystemInfoResponse>({
      version: APP_VERSION,
      build: APP_BUILD,
      versionId: VERSION_ID,
      pid: process.pid,
      packaged: system.packaged,
      busy: system.busy(),
      draining: system.lifecycle?.draining ?? false,
    }),
  );
  app.get(SYSTEM_API.tools, async (c) => {
    const project = c.req.query("project");
    const clouds = project === undefined ? [] : await cloudsOf(project);
    const tools = (await checkTools(toolSpecs(system.bins, clouds), system.probe)).map(toToolOut);
    c.header("Cache-Control", "no-store");
    return c.json<ToolsResponse>({ tools, ready: tools.every((t) => t.found || !t.required) });
  });
  app.post(SYSTEM_API.drain, async (c) => {
    if (c.req.header(SYSTEM_CONTROL_HEADER) !== "1") throw new InvalidInput(`${SYSTEM_CONTROL_HEADER} header is missing`);
    if (!system.lifecycle) throw new Conflict("this server runs from a terminal; stop it there");
    const body = (await c.req.json().catch(() => ({}))) as Partial<DrainRequest>;
    system.lifecycle.drain(body.restart === true);
    return c.json({ draining: true, busy: system.busy() }, 202);
  });
}
