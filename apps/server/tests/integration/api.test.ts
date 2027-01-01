import { describe, expect, test } from "bun:test";
import type { ErrorResponse, ProjectListResponse, ProjectResponse, PutDiagramResponse, TerraformResponse } from "@bifrost/shared";
import { createApp } from "../../src/main.js";
import { FakeUnitOfWork } from "../fakes.js";
import { orderPipeline } from "../fixtures.js";

const app = () => createApp(new FakeUnitOfWork(), { log: false, projectsRoot: "/projects" });
const json = (body: unknown, method = "PUT"): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: typeof body === "string" ? body : JSON.stringify(body),
});
type App = ReturnType<typeof app>;
const create = async (a: App, name: string) => (await (await a.request("/api/projects", json({ name }, "POST"))).json()) as ProjectResponse;

describe("HTTP API", () => {
  test("health", async () => {
    expect(await (await app().request("/api/health")).json()).toEqual({ status: "ok", version: "0.1.0", build: "dev" });
  });

  test("create, list, rename and delete projects", async () => {
    const a = app();
    const res = await a.request("/api/projects", json({ name: "  Orders " }, "POST"));
    expect(res.status).toBe(201);
    const orders = (await res.json()) as ProjectResponse;
    expect(orders.name).toBe("Orders");
    await create(a, "Shop");
    const list = (await (await a.request("/api/projects")).json()) as ProjectListResponse;
    expect(list.root).toBe("/projects");
    expect(list.projects.map((p) => p.name).sort()).toEqual(["Orders", "Shop"]);

    const renamed = await a.request(`/api/projects/${orders.id}`, json({ name: "Billing" }, "PATCH"));
    expect(((await renamed.json()) as ProjectResponse).name).toBe("Billing");
    expect((await a.request(`/api/projects/${orders.id}`, { method: "DELETE" })).status).toBe(204);
    expect((await a.request(`/api/projects/${orders.id}`)).status).toBe(404);
  });

  test("a taken name is 409, a blank one or an extra field is 400", async () => {
    const a = app();
    await create(a, "Orders");
    expect((await a.request("/api/projects", json({ name: "ORDERS" }, "POST"))).status).toBe(409);
    expect((await a.request("/api/projects", json({ name: "   " }, "POST"))).status).toBe(400);
    expect((await a.request("/api/projects", json({ name: "x", path: "/etc" }, "POST"))).status).toBe(400);
    expect((await a.request("/api/projects", json({ name: "x".repeat(81) }, "POST"))).status).toBe(400);
  });

  test("each project keeps its own diagram", async () => {
    const a = app();
    const one = await create(a, "One");
    const two = await create(a, "Two");
    const put = await a.request(`/api/projects/${one.id}/diagram`, json(orderPipeline()));
    expect(((await put.json()) as PutDiagramResponse).ok).toBe(true);
    expect(await (await a.request(`/api/projects/${one.id}/diagram`)).json()).toMatchObject({ name: "Orders" });
    expect(await (await a.request(`/api/projects/${two.id}/diagram`)).json()).toMatchObject({ nodes: [] });
  });

  test("diagram of an unknown project is 404", async () => {
    expect((await app().request("/api/projects/nope/diagram")).status).toBe(404);
  });

  test("invalid diagram is 400 with an error message", async () => {
    const a = app();
    const p = await create(a, "One");
    const res = await a.request(`/api/projects/${p.id}/diagram`, json({ version: 1, name: "x", nodes: [], edges: [{ id: "e", source: "a", target: "b" }] }));
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorResponse).error).toContain("missing node");
  });

  test("malformed JSON is 400", async () => {
    const a = app();
    const p = await create(a, "One");
    expect((await a.request(`/api/projects/${p.id}/diagram`, json("{nope"))).status).toBe(400);
  });

  test("terraform for a posted diagram uses the project name", async () => {
    const a = app();
    const p = await create(a, "Payments");
    const body = (await (await a.request(`/api/projects/${p.id}/terraform`, json(orderPipeline(), "POST"))).json()) as TerraformResponse;
    expect(body.files.map((f) => f.name)).toContain("main.tf");
    expect(body.files.find((f) => f.name === "variables.tf")?.content).toContain('"payments"');
  });

  test("terraform for the saved diagram of a new project", async () => {
    const a = app();
    const p = await create(a, "Empty");
    const body = (await (await a.request(`/api/projects/${p.id}/terraform`)).json()) as TerraformResponse;
    expect(body.files.map((f) => f.name)).toEqual(["versions.tf", "variables.tf", "main.tf"]);
  });
});
