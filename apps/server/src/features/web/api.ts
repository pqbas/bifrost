import type { Hono } from "hono";
import { API_TOKEN_META } from "@bifrost/shared";
import type { ApiAccess } from "../access/domain.js";

/** The built frontend, served by the packaged server: URL path (`/index.html`, `/assets/…`) to file path. */
export type WebFiles = Record<string, string>;

const HASHED_ASSET = /^\/assets\//;

/** Serves the built web app on every non-API path, falling back to index.html for client-side routes. */
async function indexWithToken(file: string, access: ApiAccess): Promise<Response> {
  const html = await Bun.file(file).text();
  const meta = `<meta name="${API_TOKEN_META}" content="${access.revealToken()}" />`;
  const body = html.includes("<head>") ? html.replace("<head>", `<head>\n    ${meta}`) : `${meta}\n${html}`;
  return new Response(body, { headers: { "content-type": "text/html;charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer" } });
}

export function webRoutes(app: Hono, files: WebFiles, access?: ApiAccess): void {
  app.get("*", async (c, next) => {
    const path = c.req.path;
    if (path.startsWith("/api/")) return next();
    const exact = Object.hasOwn(files, path) ? files[path] : undefined;
    const isRoute = !exact && !/\.[a-z0-9]+$/i.test(path);
    const file = exact ?? (isRoute ? files["/index.html"] : undefined);
    if (!file) return next();
    const blob = Bun.file(file);
    const name = exact ? path : "/index.html";
    if (access && name === "/index.html") return indexWithToken(file, access);
    const cache = HASHED_ASSET.test(name) ? "public, max-age=31536000, immutable" : "no-cache";
    return new Response(blob, { headers: { "content-type": blob.type || "application/octet-stream", "cache-control": cache } });
  });
}
