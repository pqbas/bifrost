import { describe, expect, test } from "bun:test";
import { AGENT_CLIENT_HEADER, AGENT_SESSION_HEADER, DIAGRAM_BASE_REVISION_HEADER, SERVICE_KEYS_API, type Diagram, type DiagramNode, type ExternalServiceId, type ProjectResponse, type ServiceKeysResponse, type TerraformResponse } from "@bifrost/shared";
import { createApp } from "../../../src/main.js";
import { FakeUnitOfWork, MemoryKeyStore } from "../../fakes.js";
import { edge, emptyWorkspace, node } from "../../fixtures.js";

const SECRET = "sk-live-do-not-leak-1234";
const json = (body: unknown, method: string, headers: Record<string, string> = {}): RequestInit => ({
  method,
  headers: { "content-type": "application/json", ...headers },
  body: JSON.stringify(body),
});

async function setup() {
  const keys = new MemoryKeyStore();
  const app = createApp(new FakeUnitOfWork(), { log: false, projectsRoot: "/projects", keys });
  const project = (await (await app.request("/api/projects", json({ name: "Chat" }, "POST"))).json()) as ProjectResponse;
  const diagram = { ...emptyWorkspace(), nodes: [node("f", "lambda", "Chat"), node("x", "externalService")], edges: [edge("f", "x")] };
  expect((await app.request(`/api/projects/${project.id}/diagram`, json(diagram, "PUT"))).status).toBe(200);
  return { app, keys, id: project.id };
}

describe("service keys API", () => {
  test("a saved key is reported as saved but never returned", async () => {
    const { app, keys, id } = await setup();
    const before = (await (await app.request(SERVICE_KEYS_API.list(id))).json()) as ServiceKeysResponse;
    expect(before.keys).toEqual([{ nodeId: "x", saved: false }]);

    const put = await app.request(SERVICE_KEYS_API.key(id, "x"), json({ service: "openai", value: SECRET }, "PUT"));
    expect(put.status).toBe(204);
    expect(await put.text()).toBe("");
    expect(keys.saved.get(`${id}/x`)?.value).toBe(SECRET);

    const after = await app.request(SERVICE_KEYS_API.list(id));
    const text = await after.text();
    expect(text).not.toContain(SECRET);
    expect((JSON.parse(text) as ServiceKeysResponse).keys).toEqual([{ nodeId: "x", saved: true }]);

    expect((await app.request(SERVICE_KEYS_API.key(id, "x"), { method: "DELETE" })).status).toBe(204);
    expect(keys.saved.size).toBe(0);
  });

  test("rejects bad values, bad ids and unknown projects", async () => {
    const { app, id } = await setup();
    expect((await app.request(SERVICE_KEYS_API.key(id, "x"), json({ service: "openai", value: "  " }, "PUT"))).status).toBe(400);
    expect((await app.request(SERVICE_KEYS_API.key(id, "x"), json({ service: "openai", value: "a\nb" }, "PUT"))).status).toBe(400);
    expect((await app.request(SERVICE_KEYS_API.key(id, "x%20y"), json({ service: "openai", value: SECRET }, "PUT"))).status).toBe(400);
    for (const service of [undefined, "github"]) expect((await app.request(SERVICE_KEYS_API.key(id, "x"), json({ service, value: SECRET }, "PUT"))).status).toBe(400);
    expect((await app.request(SERVICE_KEYS_API.key("nope", "x"), json({ service: "openai", value: SECRET }, "PUT"))).status).toBe(404);
  });

  test("the MCP agent can never save or remove a key", async () => {
    const { app, keys, id } = await setup();
    const agent = { [AGENT_SESSION_HEADER]: "session-1234", [AGENT_CLIENT_HEADER]: "claude-code" };
    expect((await app.request(SERVICE_KEYS_API.key(id, "x"), json({ service: "openai", value: SECRET }, "PUT", agent))).status).toBe(403);
    await keys.write({ projectId: id, nodeId: "x", service: "openai" }, SECRET);
    expect((await app.request(SERVICE_KEYS_API.key(id, "x"), { method: "DELETE", headers: agent })).status).toBe(403);
    expect(keys.saved.size).toBe(1);
  });

  test("Terraform warnings block the deploy until the key is saved", async () => {
    const { app, id } = await setup();
    const warnings = async () => ((await (await app.request(`/api/projects/${id}/terraform`)).json()) as TerraformResponse).warnings;
    expect(await warnings()).toEqual([
      { message: 'Add the OpenAI API key: open External service "OpenAI" and save the key to deploy.', nodeIds: ["x"], edgeIds: [], blocksDeploy: true },
    ]);
    await app.request(SERVICE_KEYS_API.key(id, "x"), json({ service: "openai", value: SECRET }, "PUT"));
    expect(await warnings()).toEqual([]);
    const files = ((await (await app.request(`/api/projects/${id}/terraform`)).json()) as TerraformResponse).files;
    expect(JSON.stringify(files)).not.toContain(SECRET);
  });

  test("deleting the project forgets its keys", async () => {
    const { app, keys, id } = await setup();
    await app.request(SERVICE_KEYS_API.key(id, "x"), json({ service: "openai", value: SECRET }, "PUT"));
    expect((await app.request(`/api/projects/${id}`, { method: "DELETE" })).status).toBe(204);
    expect(keys.saved.size).toBe(0);
  });

  const external = (id: string, service: ExternalServiceId): DiagramNode => ({ ...node(id, "externalService"), properties: { kind: "externalService", service } });
  const withNodes = (...nodes: DiagramNode[]): Diagram => ({ ...emptyWorkspace(), nodes });

  test("removing the block or changing its service drops its key and leaves the others", async () => {
    const { app, keys, id } = await setup();
    const save = async (diagram: Diagram) => expect((await app.request(`/api/projects/${id}/diagram`, json(diagram, "PUT"))).status).toBe(200);
    await save(withNodes(external("x", "openai"), external("y", "openai"), external("z", "neon")));
    for (const [nodeId, service] of [["x", "openai"], ["y", "openai"], ["z", "neon"]] as const) await keys.write({ projectId: id, nodeId, service }, SECRET);

    await save(withNodes({ ...external("x", "openai"), name: "Renamed", position: { x: 50, y: 0 } }, external("y", "openai"), external("z", "neon")));
    expect([...keys.saved.values()].map((k) => k.nodeId)).toEqual(["x", "y", "z"]);

    await save(withNodes(external("x", "stripe"), external("z", "neon")));
    expect([...keys.saved.values()].map((k) => k.nodeId)).toEqual(["z"]);
  });

  test("a block removed through diagram changes loses its key too", async () => {
    const { app, keys, id } = await setup();
    await keys.write({ projectId: id, nodeId: "x", service: "openai" }, SECRET);
    expect((await app.request(`/api/projects/${id}/diagram/changes`, json({ changes: [{ op: "removeBlock", block: "x" }] }, "POST"))).status).toBe(200);
    expect(keys.saved.size).toBe(0);
  });

  test("a rejected diagram save keeps the key", async () => {
    const { app, keys, id } = await setup();
    await keys.write({ projectId: id, nodeId: "x", service: "openai" }, SECRET);
    const stale = json(emptyWorkspace(), "PUT", { [DIAGRAM_BASE_REVISION_HEADER]: "2001-01-01T00:00:00.000Z" });
    expect((await app.request(`/api/projects/${id}/diagram`, stale)).status).toBe(409);
    expect(keys.saved.size).toBe(1);
  });

  test("a key saved for the new service before the diagram is saved survives that save", async () => {
    const { app, id } = await setup();
    const put = (service: ExternalServiceId) => app.request(SERVICE_KEYS_API.key(id, "x"), json({ service, value: SECRET }, "PUT"));
    const status = async () => ((await (await app.request(SERVICE_KEYS_API.list(id))).json()) as ServiceKeysResponse).keys;
    await put("openai");
    await put("stripe");
    expect(await status()).toEqual([{ nodeId: "x", saved: false }]);
    await app.request(`/api/projects/${id}/diagram`, json(withNodes(external("x", "stripe")), "PUT"));
    expect(await status()).toEqual([{ nodeId: "x", saved: true }]);
  });
});
