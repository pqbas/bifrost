import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { saveDiagram } from "../../../src/features/diagram/services/diagram.js";
import { createProject, deleteProject, importLegacyDiagram, listProjects, renameProject } from "../../../src/features/projects/service.js";
import { NO_DEPLOYMENTS } from "../../../src/features/projects/domain.js";
import { LegacyDiagramFile } from "../../../src/features/projects/storage.js";
import { InvalidState } from "../../../src/shared/errors.js";
import { folderNameFor } from "../../../src/storage/project-folders.js";
import { FileUnitOfWork } from "../../../src/storage/uow.js";
import { emptyWorkspace, orderPipeline } from "../../fixtures.js";

let dir = "";
let root = "";
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "bifrost-test-"));
  root = join(dir, "projects");
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("file storage", () => {
  test("an empty or missing root lists no projects and is not created", async () => {
    expect(await listProjects(new FileUnitOfWork(root), NO_DEPLOYMENTS)).toEqual([]);
    expect(await stat(root).catch(() => null)).toBeNull();
  });

  test("creating a project makes its folder with project.json", async () => {
    const created = await createProject(new FileUnitOfWork(root), "Orders");
    expect(created.folder).toBe(join(root, "Orders"));
    expect(await Bun.file(join(root, "Orders", "project.json")).json()).toMatchObject({ id: created.id, name: "Orders" });
  });

  test("an existing folder is never reused", async () => {
    await mkdir(join(root, "Orders"), { recursive: true });
    const created = await createProject(new FileUnitOfWork(root), "Orders");
    expect(created.folder).toBe(join(root, "Orders 2"));
  });

  test("saving a diagram writes diagram.json and terraform/ inside the project folder", async () => {
    const uow = new FileUnitOfWork(root);
    const p = await createProject(uow, "Orders");
    await saveDiagram(uow, p.id, orderPipeline());
    expect((await Bun.file(join(p.folder, "diagram.json")).json()).nodes).toHaveLength(5);
    expect((await readdir(join(p.folder, "terraform"))).sort()).toContain("main.tf");
    await saveDiagram(uow, p.id, emptyWorkspace());
    expect(await Bun.file(join(p.folder, "terraform", "outputs.tf")).exists()).toBe(false);
  });

  test("rename keeps the folder and rewrites project.json", async () => {
    const uow = new FileUnitOfWork(root);
    const p = await createProject(uow, "Orders");
    await renameProject(uow, p.id, "Shop");
    expect(await Bun.file(join(p.folder, "project.json")).json()).toMatchObject({ name: "Shop" });
    expect((await listProjects(uow, NO_DEPLOYMENTS))[0]?.project.name).toBe("Shop");
  });

  test("delete moves the folder to .trash instead of erasing it", async () => {
    const uow = new FileUnitOfWork(root);
    const p = await createProject(uow, "Orders");
    await saveDiagram(uow, p.id, orderPipeline());
    await deleteProject(uow, NO_DEPLOYMENTS, p.id);
    expect(await listProjects(uow, NO_DEPLOYMENTS)).toEqual([]);
    const trashed = await readdir(join(root, ".trash"));
    expect(trashed).toHaveLength(1);
    expect(await Bun.file(join(root, ".trash", trashed[0] ?? "", "diagram.json")).exists()).toBe(true);
  });

  test("a failed use case leaves no project and no folder behind", async () => {
    const uow = new FileUnitOfWork(root);
    const failing = uow.run(async (tx) => {
      await tx.projects.add({ id: "x", name: "Ghost", createdAt: "", updatedAt: "" });
      throw new Error("boom");
    });
    await expect(failing).rejects.toThrow("boom");
    expect(await readdir(root)).toEqual([]);
  });

  test("a corrupted diagram is InvalidState", async () => {
    const uow = new FileUnitOfWork(root);
    const p = await createProject(uow, "Orders");
    await writeFile(join(p.folder, "diagram.json"), JSON.stringify({ version: 1 }));
    await expect(uow.run((tx) => tx.diagrams.get(p.id))).rejects.toBeInstanceOf(InvalidState);
  });

  test("folder names drop characters that are unsafe on disk", () => {
    expect(folderNameFor("a/b:c")).toBe("a-b-c");
    expect(folderNameFor("  ..  ")).toBe("project");
  });
});

describe("legacy diagram file", () => {
  test("is copied into a Demo project and renamed, never deleted, and a rerun is a no-op", async () => {
    const legacyFile = join(dir, "data", "diagram.json");
    await mkdir(join(dir, "data"));
    await writeFile(legacyFile, JSON.stringify(orderPipeline()));
    const uow = new FileUnitOfWork(root);

    const result = await importLegacyDiagram(uow, new LegacyDiagramFile(legacyFile));
    expect(result.status).toBe("imported");
    expect(await Bun.file(legacyFile).exists()).toBe(false);
    expect((await Bun.file(`${legacyFile}.migrated`).json()).nodes).toHaveLength(5);
    expect((await Bun.file(join(root, "Demo", "diagram.json")).json()).nodes).toHaveLength(5);

    expect(await importLegacyDiagram(uow, new LegacyDiagramFile(legacyFile))).toEqual({ status: "none" });
    expect(await listProjects(uow, NO_DEPLOYMENTS)).toHaveLength(1);
  });

  test("an invalid legacy file is left in place", async () => {
    const legacyFile = join(dir, "diagram.json");
    await writeFile(legacyFile, "{}");
    await expect(importLegacyDiagram(new FileUnitOfWork(root), new LegacyDiagramFile(legacyFile))).rejects.toBeInstanceOf(InvalidState);
    expect(await Bun.file(legacyFile).exists()).toBe(true);
  });
});
