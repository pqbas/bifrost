import type { Hono } from "hono";
import { DEPLOY_API, type DeployProfilesResponse, type DeployRunLogResponse, type DeployRunsResponse } from "@bifrost/shared";
import { idParam, readJsonBody } from "#server/http-input.js";
import { streamLive } from "#server/http-live.js";
import type { DeployService } from "../services/deploy-service.js";
import { LiveDeploy } from "../services/live-deploy.js";
import { parseSettingsBody, parseStartBody, runIdParam } from "./schemas.js";

const HEARTBEAT_MS = 8000;

export function deployRoutes(app: Hono, deploy: DeployService): void {
  app.get(DEPLOY_API.status(":id"), async (c) => c.json(await deploy.status(idParam(c))));
  app.put(DEPLOY_API.settings(":id"), async (c) => c.json(await deploy.updateSettings(idParam(c), parseSettingsBody(await readJsonBody(c)))));
  app.get(DEPLOY_API.profiles(":id"), async (c) => {
    await deploy.status(idParam(c));
    return c.json<DeployProfilesResponse>({ profiles: await deploy.profiles() });
  });
  app.get(DEPLOY_API.identity(":id"), async (c) => c.json(await deploy.identity(idParam(c))));
  app.get(DEPLOY_API.gcpProjects(":id"), async (c) => c.json(await deploy.googleProjects(idParam(c))));
  app.get(DEPLOY_API.gcpIdentity(":id"), async (c) => c.json(await deploy.googleIdentity(idParam(c))));
  app.get(DEPLOY_API.gcpBilling(":id"), async (c) => c.json(await deploy.googleBilling(idParam(c), c.req.raw.signal)));
  app.post(DEPLOY_API.check(":id"), async (c) => {
    const { started, status } = await deploy.check(idParam(c));
    return c.json(status, started ? 202 : 200);
  });
  app.post(DEPLOY_API.start(":id"), async (c) => {
    const { kind, account, gcp } = parseStartBody(await readJsonBody(c));
    return c.json(await deploy.start(idParam(c), kind, account, gcp), 202);
  });
  app.get(DEPLOY_API.runs(":id"), async (c) => c.json<DeployRunsResponse>({ runs: await deploy.runHistory(idParam(c)) }));
  app.get(DEPLOY_API.runLog(":id", ":runId"), async (c) => c.json<DeployRunLogResponse>(await deploy.runLog(idParam(c), runIdParam(c.req.param("runId")))));
  app.post(DEPLOY_API.approve(":id", ":runId"), async (c) => c.json(await deploy.approve(idParam(c), runIdParam(c.req.param("runId"))), 202));
  app.post(DEPLOY_API.cancel(":id", ":runId"), async (c) => c.json(await deploy.cancel(idParam(c), runIdParam(c.req.param("runId")))));
  app.post(DEPLOY_API.discard(":id", ":runId"), async (c) => c.json(await deploy.discard(idParam(c), runIdParam(c.req.param("runId")))));

  app.get(DEPLOY_API.events(":id"), async (c) => {
    const projectId = idParam(c);
    // Answers 404 as JSON, which is no longer possible once the stream starts.
    await deploy.status(projectId);
    return streamLive(c, {
      heartbeatMs: HEARTBEAT_MS,
      ping: ": ping\n\n",
      open: (wake) => {
        const live = new LiveDeploy(deploy, projectId, wake);
        return {
          next: async () => (await live.next()).map(({ name, data }) => ({ event: name, data: JSON.stringify(data) })),
          close: () => live.close(),
        };
      },
    });
  });
}
