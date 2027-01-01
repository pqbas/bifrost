import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Diagram, ProjectResponse, TemplateListResponse } from "@bifrost/shared";
import { createApp } from "../../../src/main.js";
import { TemplateFolder } from "../../../src/features/templates/storage.js";
import { FakeUnitOfWork } from "../../fakes.js";

const EXAMPLES = join(import.meta.dir, "../../../../../examples/architectures");
const post = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const app = (folder = EXAMPLES) => createApp(new FakeUnitOfWork(), { log: false, projectsRoot: "/projects", templates: new TemplateFolder(folder) });

describe("templates API", () => {
  test("lists every example architecture, sorted by file, with a title and a description", async () => {
    const files = (await readdir(EXAMPLES)).filter((f) => f.endsWith(".json")).sort();
    const { templates } = (await (await app().request("/api/templates")).json()) as TemplateListResponse;
    expect(templates.map((t) => `${t.id}.json`)).toEqual(files);
    for (const t of templates) {
      expect(t.name.length).toBeGreaterThan(0);
      expect(t.description.length).toBeGreaterThan(0);
      expect(t.kinds.length).toBeGreaterThan(0);
    }
    expect(templates.find((t) => t.id === "04-ec2-rds-s3")?.kinds).toEqual(["ec2", "rds", "s3"]);
  });

  test("adding a JSON file adds a template, and an invalid one is skipped", async () => {
    const folder = await mkdtemp(join(tmpdir(), "bifrost-templates-"));
    try {
      await writeFile(join(folder, "01-one.json"), JSON.stringify({ version: 1, name: "Uno", description: "Uno solo.", nodes: [{ id: "a", kind: "s3", position: { x: 0, y: 0 } }], edges: [] }));
      await writeFile(join(folder, "02-bad.json"), JSON.stringify({ version: 1, name: "Malo", nodes: [{ id: "a", kind: "nope" }], edges: [] }));
      await writeFile(join(folder, "notes.txt"), "not a template");
      const { templates } = (await (await app(folder).request("/api/templates")).json()) as TemplateListResponse;
      expect(templates).toEqual([{ id: "01-one", name: "Uno", description: "Uno solo.", kinds: ["s3"], blocks: 1, connections: 0 }]);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });

  for (const id of ["01-alb-fargate-rds-redis", "02-api-lambda-s3-textract-bedrock", "03-sns-fanout-eventbridge-stepfunctions", "04-ec2-rds-s3"])
    test(`creating from ${id} copies its diagram, and saving the copy leaves the example untouched`, async () => {
      const a = app();
      const file = join(EXAMPLES, `${id}.json`);
      const original = await readFile(file, "utf8");
      const example = JSON.parse(original) as Diagram;
      const res = await a.request("/api/projects", post({ name: "Prueba", template: id }));
      expect(res.status).toBe(201);
      const created = (await res.json()) as ProjectResponse;
      const diagram = (await (await a.request(`/api/projects/${created.id}/diagram`)).json()) as Diagram;
      expect(diagram.name).toBe("Prueba");
      expect(diagram.nodes).toEqual(example.nodes);
      expect(diagram.edges).toEqual(example.edges);
      const edited = { ...diagram, nodes: diagram.nodes.slice(1), edges: [] };
      expect((await a.request(`/api/projects/${created.id}/diagram`, { ...post(edited), method: "PUT" })).status).toBe(200);
      expect(await readFile(file, "utf8")).toBe(original);
      const terraform = await (await a.request(`/api/projects/${created.id}/terraform`)).json();
      expect(terraform).toBeTruthy();
    });

  test("an unknown or malformed template is 400, an empty project still works without one", async () => {
    const a = app();
    expect((await a.request("/api/projects", post({ name: "X", template: "nope" }))).status).toBe(400);
    expect((await a.request("/api/projects", post({ name: "Y", template: "../etc/passwd" }))).status).toBe(400);
    expect((await a.request("/api/projects", post({ name: "Z", template: 3 }))).status).toBe(400);
    const empty = (await (await a.request("/api/projects", post({ name: "Vacío" }))).json()) as ProjectResponse;
    expect(await (await a.request(`/api/projects/${empty.id}/diagram`)).json()).toMatchObject({ nodes: [], edges: [] });
  });
});
