import { describe, expect, test } from "bun:test";
import {
  createProject,
  deleteProject,
  getProject,
  importLegacyDiagram,
  listProjects,
  renameProject,
} from "../../../src/features/projects/service.js";
import { NO_DEPLOYMENTS } from "../../../src/features/projects/domain.js";
import { Conflict, NotFound } from "../../../src/shared/errors.js";
import { FakeDiagramRepository, FakeLegacyDiagram, FakeProjectRepository, FakeUnitOfWork, project } from "../../fakes.js";
import { emptyWorkspace, orderPipeline } from "../../fixtures.js";

const at = (iso: string) => () => new Date(iso);

describe("projects service", () => {
  test("creates a project with timestamps and commits once", async () => {
    const uow = new FakeUnitOfWork();
    const created = await createProject(uow, "Orders", at("2026-03-01T00:00:00.000Z"));
    expect(created).toMatchObject({ name: "Orders", createdAt: "2026-03-01T00:00:00.000Z", updatedAt: "2026-03-01T00:00:00.000Z" });
    expect(created.id).toBeTruthy();
    expect(await getProject(uow, created.id)).toEqual(created);
    expect(uow.commits).toBe(2);
  });

  test("names are unique ignoring letter case", async () => {
    const uow = new FakeUnitOfWork(new FakeProjectRepository([project("p1", "Orders")]));
    await expect(createProject(uow, "orders")).rejects.toBeInstanceOf(Conflict);
    expect(uow.projects.stored.size).toBe(1);
    expect(uow.rollbacks).toBe(1);
  });

  test("lists projects with counts, most recently edited first", async () => {
    const projects = new FakeProjectRepository([project("old", "Old", "2026-01-01T00:00:00.000Z"), project("new", "New", "2026-02-01T00:00:00.000Z")]);
    const diagrams = new FakeDiagramRepository([["old", { ...orderPipeline(), updatedAt: "2026-05-01T00:00:00.000Z" }]]);
    const list = await listProjects(new FakeUnitOfWork(projects, diagrams), NO_DEPLOYMENTS);
    expect(list.map((s) => s.project.id)).toEqual(["old", "new"]);
    expect(list[0]).toMatchObject({ blocks: 5, connections: 4, editedAt: "2026-05-01T00:00:00.000Z" });
    expect(list[1]).toMatchObject({ blocks: 0, connections: 0, editedAt: "2026-02-01T00:00:00.000Z" });
  });

  test("rename keeps the id, moves updatedAt and regenerates the Terraform", async () => {
    const uow = new FakeUnitOfWork(new FakeProjectRepository([project("p1", "Orders")]), new FakeDiagramRepository([["p1", orderPipeline()]]));
    const renamed = await renameProject(uow, "p1", "Shop", at("2026-04-01T00:00:00.000Z"));
    expect(renamed).toMatchObject({ id: "p1", name: "Shop", updatedAt: "2026-04-01T00:00:00.000Z" });
    const variables = uow.terraformFiles.stored.get("p1")?.find((f) => f.name === "variables.tf")?.content ?? "";
    expect(variables).toContain('"shop"');
  });

  test("rename to its own name in another case is allowed, to another project's name is not", async () => {
    const uow = new FakeUnitOfWork(new FakeProjectRepository([project("p1", "Orders"), project("p2", "Shop")]));
    expect((await renameProject(uow, "p1", "ORDERS")).name).toBe("ORDERS");
    await expect(renameProject(uow, "p1", "shop")).rejects.toBeInstanceOf(Conflict);
  });

  test("rename or delete of an unknown project is NotFound", async () => {
    await expect(renameProject(new FakeUnitOfWork(), "nope", "x")).rejects.toBeInstanceOf(NotFound);
    await expect(deleteProject(new FakeUnitOfWork(), NO_DEPLOYMENTS, "nope")).rejects.toBeInstanceOf(NotFound);
  });

  test("delete removes the project", async () => {
    const uow = new FakeUnitOfWork(new FakeProjectRepository([project("p1", "Orders")]));
    await deleteProject(uow, NO_DEPLOYMENTS, "p1");
    expect(uow.projects.stored.size).toBe(0);
  });
});

describe("legacy diagram import", () => {
  test("nothing to import when there is no legacy diagram", async () => {
    expect(await importLegacyDiagram(new FakeUnitOfWork(), new FakeLegacyDiagram(null))).toEqual({ status: "none" });
  });

  test("imports the legacy diagram as a Demo project, then archives the source", async () => {
    const uow = new FakeUnitOfWork();
    const legacy = new FakeLegacyDiagram(orderPipeline());
    const result = await importLegacyDiagram(uow, legacy);
    expect(result.status).toBe("imported");
    if (result.status === "none") throw new Error("unreachable");
    expect(result.project.name).toBe("Demo");
    expect(uow.diagrams.stored.get(result.project.id)?.nodes).toEqual(orderPipeline().nodes);
    expect(uow.terraformFiles.stored.has(result.project.id)).toBe(true);
    expect(legacy.archived).toBe(true);
  });

  test("is idempotent: a second run with the source still there creates no duplicate", async () => {
    const uow = new FakeUnitOfWork();
    const legacy = new FakeLegacyDiagram(orderPipeline());
    legacy.archive = async () => undefined;
    await importLegacyDiagram(uow, legacy);
    const again = await importLegacyDiagram(uow, legacy);
    expect(again.status).toBe("already-imported");
    expect(uow.projects.stored.size).toBe(1);
  });

  test("never archives the source when the copy cannot be verified", async () => {
    const uow = new FakeUnitOfWork();
    uow.diagrams.update = async (id) => {
      uow.diagrams.stored.set(id, emptyWorkspace());
    };
    const legacy = new FakeLegacyDiagram(orderPipeline());
    await expect(importLegacyDiagram(uow, legacy)).rejects.toThrow("could not be verified");
    expect(legacy.archived).toBe(false);
  });

  test("picks a free name when Demo is taken", async () => {
    const uow = new FakeUnitOfWork(new FakeProjectRepository([project("p1", "demo")]));
    const result = await importLegacyDiagram(uow, new FakeLegacyDiagram(orderPipeline()));
    expect(result.status === "imported" && result.project.name).toBe("Demo 2");
  });
});
