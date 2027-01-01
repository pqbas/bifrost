import type { Hono } from "hono";
import { WEB_CRASH_API } from "@bifrost/shared";
import { readLimitedJsonBody } from "#server/http-input.js";
import type { ServerLog } from "#server/log/server-log.js";
import { parseCrashReport } from "./domain.js";

const REPORT_MAX_BYTES = 131_072;

export function webCrashRoutes(app: Hono, log: ServerLog): void {
  app.post(WEB_CRASH_API, async (c) => {
    const { message, stack } = parseCrashReport(await readLimitedJsonBody(c, REPORT_MAX_BYTES, "The crash report is too large."));
    log.error("web", message, { stack });
    return c.body(null, 204);
  });
}
