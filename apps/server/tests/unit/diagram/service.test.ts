import { describe, expect, test } from "bun:test";
import { getDiagram, saveDiagram } from "../../../src/features/diagram/services/diagram.js";
import { InvalidState, NotFound } from "../../../src/shared/errors.js";
import { FakeDiagramRepository, FakeProjectRepository, FakeUnitOfWork, project } from "../../fakes.js";
import { orderPipeline } from "../../fixtures.js";

const withProject = (diagrams = new FakeDiagramRepository()) => new FakeUnitOfWork(new FakeProjectRepository([project("p1", "Orders")]), diagrams);

describe("diagram service", () => {
  test("returns an empty diagram when nothing was saved", async () => {
    const diagram = await getDiagram(withProject(), "p1");
    expect(diagram.nodes).toEqual([]);
    expect(diagram.name).toBe("Untitled");
  });

  test("returns the saved diagram of that project", async () => {
    const uow = withProject(new FakeDiagramRepository([["p1", orderPipeline()]]));
    expect((await getDiagram(uow, "p1")).nodes).toHaveLength(5);
  });

  test("an unknown project is NotFound, not an empty diagram", async () => {
    await expect(getDiagram(withProject(), "nope")).rejects.toBeInstanceOf(NotFound);
    await expect(saveDiagram(withProject(), "nope", orderPipeline())).rejects.toBeInstanceOf(NotFound);
  });

  test("save stamps updatedAt, stores it, writes its Terraform and commits once", async () => {
    const uow = withProject();
    const saved = await saveDiagram(uow, "p1", orderPipeline(), () => new Date("2026-01-02T03:04:05.000Z"));
    expect(saved.updatedAt).toBe("2026-01-02T03:04:05.000Z");
    expect(uow.diagrams.stored.get("p1")).toEqual(saved);
    expect(uow.terraformFiles.stored.get("p1")?.map((f) => f.name)).toContain("main.tf");
    expect(uow.commits).toBe(1);
  });

  test("errors other than a missing diagram propagate and roll back", async () => {
    const repo = new FakeDiagramRepository();
    repo.get = async () => {
      throw new InvalidState("corrupted");
    };
    const uow = withProject(repo);
    await expect(getDiagram(uow, "p1")).rejects.toBeInstanceOf(InvalidState);
    expect(uow.rollbacks).toBe(1);
  });
});
