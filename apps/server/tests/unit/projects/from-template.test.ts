import { describe, expect, test } from "bun:test";
import { createProjectFromTemplate } from "../../../src/features/projects/service.js";
import type { Template } from "../../../src/features/templates/domain.js";
import { toTemplateListOut } from "../../../src/features/templates/schemas.js";
import { listTemplates } from "../../../src/features/templates/service.js";
import { Conflict, InvalidInput } from "../../../src/shared/errors.js";
import { FakeProjectRepository, FakeTemplateCatalog, FakeUnitOfWork, project } from "../../fakes.js";
import { orderPipeline } from "../../fixtures.js";

const at = () => new Date("2026-06-01T00:00:00.000Z");
const orders = (): Template => ({ id: "01-orders", name: "Pedidos", description: "Una cola y sus workers.", diagram: orderPipeline() });

describe("project from a template", () => {
  test("lists templates with their kinds and counts", async () => {
    const out = toTemplateListOut(await listTemplates(new FakeTemplateCatalog([orders()])));
    const diagram = orderPipeline();
    expect(out.templates).toEqual([
      {
        id: "01-orders",
        name: "Pedidos",
        description: "Una cola y sus workers.",
        kinds: [...new Set(diagram.nodes.map((n) => n.kind))],
        blocks: diagram.nodes.length,
        connections: diagram.edges.length,
      },
    ]);
  });

  test("copies the template diagram, renamed after the project, and writes its Terraform", async () => {
    const template = orders();
    const uow = new FakeUnitOfWork();
    const created = await createProjectFromTemplate(uow, new FakeTemplateCatalog([template]), "Tienda", "01-orders", at);
    const diagram = uow.diagrams.stored.get(created.id);
    expect(diagram).toMatchObject({ name: "Tienda", updatedAt: "2026-06-01T00:00:00.000Z", nodes: template.diagram.nodes, edges: template.diagram.edges });
    expect(uow.terraformFiles.stored.get(created.id)?.map((f) => f.name)).toContain("main.tf");
    expect(uow.commits).toBe(1);
  });

  test("editing the new diagram never changes the template", async () => {
    const template = orders();
    const before = structuredClone(template.diagram);
    const uow = new FakeUnitOfWork();
    const created = await createProjectFromTemplate(uow, new FakeTemplateCatalog([template]), "Tienda", "01-orders", at);
    const copy = uow.diagrams.stored.get(created.id);
    copy?.nodes[0]?.position && (copy.nodes[0].position.x += 500);
    copy?.nodes.pop();
    expect(template.diagram).toEqual(before);
  });

  test("an unknown template is InvalidInput and a taken name is Conflict, both without changes", async () => {
    const uow = new FakeUnitOfWork(new FakeProjectRepository([project("p1", "Tienda")]));
    const catalog = new FakeTemplateCatalog([orders()]);
    await expect(createProjectFromTemplate(uow, catalog, "Otra", "nope")).rejects.toBeInstanceOf(InvalidInput);
    await expect(createProjectFromTemplate(uow, catalog, "tienda", "01-orders")).rejects.toBeInstanceOf(Conflict);
    expect(uow.projects.stored.size).toBe(1);
    expect(uow.diagrams.stored.size).toBe(0);
  });
});
