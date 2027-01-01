import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ACCESS_API, API, API_TOKEN_ERROR, API_TOKEN_HEADER, API_TOKEN_META, DEPLOY_API, type AccessTicketResponse, type ErrorResponse } from "@bifrost/shared";
import { createApp } from "../../../src/main.js";
import { ApiAccess } from "../../../src/features/access/domain.js";
import { removeTokenFile, writeTokenFile } from "../../../src/features/access/token-file.js";
import { DeployService } from "../../../src/features/deploy/services/deploy-service.js";
import { SimulatedAws } from "../../../src/features/deploy/aws/adapters/simulated.js";
import { SimulatedTerraform } from "../../../src/features/deploy/adapters/simulated-terraform.js";
import { FileDeployWorkspace } from "../../../src/features/deploy/adapters/workspace.js";
import { FakeUnitOfWork } from "../../fakes.js";

const PORT = 47999;
const TOKEN = "test-token-0123456789";
const ORIGIN = `http://127.0.0.1:${PORT}`;
const uow = new FakeUnitOfWork();
const deploy = new DeployService({ uow, workspace: new FileDeployWorkspace(), runner: new SimulatedTerraform(0), aws: new SimulatedAws(), simulated: true });
const access = new ApiAccess({ port: PORT, extraOrigins: ["http://127.0.0.1:5173"] }, TOKEN);

let dir = "";
let app: ReturnType<typeof createApp>;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "bifrost-guard-"));
  await writeFile(join(dir, "index.html"), "<!doctype html><html><head><title>Bifrost</title></head><body></body></html>");
  app = createApp(uow, { log: false, projectsRoot: "/projects", access, deploy, web: { "/index.html": join(dir, "index.html") } });
});
afterAll(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

const url = (path: string): string => `http://127.0.0.1:${PORT}${path}`;
const ok = (extra: Record<string, string> = {}): Record<string, string> => ({ host: `127.0.0.1:${PORT}`, [API_TOKEN_HEADER]: TOKEN, ...extra });
const write = (extra: Record<string, string> = {}): Record<string, string> => ok({ "content-type": "application/json", origin: ORIGIN, "sec-fetch-site": "same-origin", ...extra });
const createBody = JSON.stringify({ name: "Pedidos" });

async function errorOf(res: Response): Promise<ErrorResponse> {
  return (await res.json()) as ErrorResponse;
}

describe("local API guard", () => {
  test("the app's own requests pass: same-origin browser writes, and token-only clients such as the MCP", async () => {
    expect((await app.request(url(API.projects), { headers: ok() })).status).toBe(200);
    expect((await app.request(url(API.projects), { method: "POST", headers: write(), body: createBody })).status).toBe(201);
    const mcp = await app.request(url(API.projects), { method: "POST", headers: ok({ "content-type": "application/json" }), body: JSON.stringify({ name: "Otro" }) });
    expect(mcp.status).toBe(201);
    const dev = await app.request(url(API.projects), { headers: ok({ host: "localhost:" + PORT, origin: "http://127.0.0.1:5173" }) });
    expect(dev.status).toBe(200);
  });

  test("a foreign Host is rejected on every path, which stops DNS rebinding from reading the API or the page", async () => {
    for (const host of ["evil.example:47999", `127.0.0.1:${PORT + 1}`, "127.0.0.1", "attacker.127.0.0.1.nip.io:47999"]) {
      expect((await app.request(url(API.projects), { headers: ok({ host }) })).status).toBe(403);
      expect((await app.request(url("/"), { headers: { host } })).status).toBe(403);
    }
  });

  test("a foreign Origin or a cross-site fetch is rejected, even with the token", async () => {
    const foreign = await app.request(url(API.projects), { method: "POST", headers: write({ origin: "https://evil.example", "sec-fetch-site": "cross-site" }), body: createBody });
    expect(foreign.status).toBe(403);
    const otherPort = await app.request(url(API.projects), { method: "POST", headers: write({ origin: "http://127.0.0.1:3000", "sec-fetch-site": "same-site" }), body: createBody });
    expect(otherPort.status).toBe(403);
    const originOnly = await app.request(url(API.projects), { method: "POST", headers: ok({ "content-type": "application/json", origin: "https://evil.example" }), body: createBody });
    expect(originOnly.status).toBe(403);
    expect((await app.request(url(API.projects), { headers: ok({ "sec-fetch-site": "cross-site" }) })).status).toBe(403);
  });

  test("a write that isn't declared JSON is rejected, so a preflight-free text/plain form post can't land", async () => {
    const plain = await app.request(url(API.projects), { method: "POST", headers: write({ "content-type": "text/plain;charset=UTF-8" }), body: createBody });
    expect(plain.status).toBe(415);
    const none = await app.request(url(API.projects), { method: "POST", headers: { host: `127.0.0.1:${PORT}`, [API_TOKEN_HEADER]: TOKEN }, body: createBody });
    expect(none.status).toBe(415);
    const form = await app.request(url(DEPLOY_API.start("p1")), { method: "POST", headers: write({ "content-type": "application/x-www-form-urlencoded" }), body: "kind=destroy" });
    expect(form.status).toBe(415);
  });

  test("a missing or wrong token is rejected on reads, writes and event streams", async () => {
    const missing = await app.request(url(API.projects), { headers: { host: `127.0.0.1:${PORT}` } });
    expect(missing.status).toBe(401);
    expect((await errorOf(missing)).code).toBe(API_TOKEN_ERROR);
    expect((await app.request(url(API.projects), { headers: ok({ [API_TOKEN_HEADER]: "wrong" }) })).status).toBe(401);
    expect((await app.request(url(API.projects), { method: "POST", headers: write({ [API_TOKEN_HEADER]: TOKEN.slice(0, -1) }), body: createBody })).status).toBe(401);
    expect((await app.request(url(DEPLOY_API.identity("p1")), { headers: { host: `127.0.0.1:${PORT}` } })).status).toBe(401);
    expect((await app.request(url(API.diagramEvents("p1")), { headers: { host: `127.0.0.1:${PORT}` } })).status).toBe(401);
    expect((await app.request(url(DEPLOY_API.events("p1")), { headers: { host: `127.0.0.1:${PORT}` } })).status).toBe(401);
    expect((await app.request(url("/api/agent/events"), { headers: { host: `127.0.0.1:${PORT}` } })).status).toBe(401);
    expect((await app.request(url(`${API.diagramEvents("p1")}?ticket=made-up`), { headers: { host: `127.0.0.1:${PORT}` } })).status).toBe(401);
  });

  test("an event stream opens with a one-shot ticket that works once, only on GET", async () => {
    const res = await app.request(url(ACCESS_API.ticket), { method: "POST", headers: write(), body: "{}" });
    const { ticket } = (await res.json()) as AccessTicketResponse;
    const controller = new AbortController();
    const stream = await app.request(url(`/api/agent/events?ticket=${ticket}`), { headers: { host: `127.0.0.1:${PORT}` }, signal: controller.signal });
    expect(stream.status).toBe(200);
    expect(stream.headers.get("content-type")).toContain("text/event-stream");
    controller.abort();
    expect((await app.request(url(`/api/agent/events?ticket=${ticket}`), { headers: { host: `127.0.0.1:${PORT}` } })).status).toBe(401);
    const other = (await (await app.request(url(ACCESS_API.ticket), { method: "POST", headers: write(), body: "{}" })).json()) as AccessTicketResponse;
    const writeWithTicket = await app.request(url(`${API.projects}?ticket=${other.ticket}`), { method: "POST", headers: { host: `127.0.0.1:${PORT}`, "content-type": "application/json" }, body: createBody });
    expect(writeWithTicket.status).toBe(401);
    expect((await app.request(url(ACCESS_API.ticket), { method: "POST", headers: { host: `127.0.0.1:${PORT}`, "content-type": "application/json" }, body: "{}" })).status).toBe(401);
  });

  test("the served page carries the token for its own scripts and is never cached", async () => {
    const page = await app.request(url("/projects/abc"), { headers: { host: `127.0.0.1:${PORT}` } });
    expect(page.status).toBe(200);
    expect(await page.text()).toContain(`<meta name="${API_TOKEN_META}" content="${TOKEN}" />`);
    expect(page.headers.get("cache-control")).toBe("no-store");
  });

  test("destroy needs the typed confirmation on the server too", async () => {
    const created = (await (await app.request(url(API.projects), { method: "POST", headers: write(), body: JSON.stringify({ name: "Destruible" }) })).json()) as { id: string };
    const res = await app.request(url(DEPLOY_API.start(created.id)), { method: "POST", headers: write(), body: JSON.stringify({ kind: "destroy", account: "123456789012" }) });
    expect(res.status).toBe(400);
    expect((await errorOf(res)).error).toContain("destroy");
  });
});

describe("ApiAccess", () => {
  test("tickets expire and a fresh access has its own random token", () => {
    let now = 0;
    const a = new ApiAccess({ port: PORT }, TOKEN, () => now);
    const t = a.issueTicket();
    now = 31_000;
    expect(a.redeemTicket(t)).toBe(false);
    const b = new ApiAccess({ port: PORT });
    expect(b.revealToken()).not.toBe(new ApiAccess({ port: PORT }).revealToken());
    expect(b.revealToken().length).toBeGreaterThanOrEqual(40);
    expect(JSON.stringify({ b })).not.toContain(b.revealToken());
  });

  test("the token file is readable only by the user and removed on shutdown", async () => {
    const file = join(dir, "support", "tokens", `api-${PORT}.token`);
    writeTokenFile(file, TOKEN);
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect((await stat(join(dir, "support", "tokens"))).mode & 0o777).toBe(0o700);
    expect(await Bun.file(file).text()).toBe(TOKEN);
    removeTokenFile(file, "another-servers-token");
    expect(await Bun.file(file).exists()).toBe(true);
    removeTokenFile(file, TOKEN);
    expect(await Bun.file(file).exists()).toBe(false);
  });
});
