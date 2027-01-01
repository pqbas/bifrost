import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HandoffResponse, OpenFolderResponse } from "@bifrost/shared";
import { FileDeployWorkspace } from "../../../src/features/deploy/adapters/workspace.js";
import { saveDiagram } from "../../../src/features/diagram/services/diagram.js";
import { FileHandoffBundle } from "../../../src/features/handoff/adapters/file-store.js";
import type { FolderOpener } from "../../../src/features/handoff/domain/ports.js";
import { generateTerraform } from "../../../src/features/terraform/domain/generate.js";
import { createProject } from "../../../src/features/projects/service.js";
import { createApp } from "../../../src/main.js";
import { FileUnitOfWork } from "../../../src/storage/uow.js";
import { orderPipeline } from "../../fixtures.js";

let dir = "";
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "bifrost-handoff-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

class RecordingOpener implements FolderOpener {
  opened: string[] = [];
  async open(folder: string): Promise<void> {
    this.opened.push(folder);
  }
}

async function setup() {
  const uow = new FileUnitOfWork(join(dir, "projects"));
  const project = await createProject(uow, "Orders");
  await saveDiagram(uow, project.id, orderPipeline());
  return { uow, project };
}

describe("handoff files on disk", () => {
  test("a save scaffolds the code folders and the docs, and the next save keeps edited code", async () => {
    const { uow, project } = await setup();
    const handler = join(project.folder, "code", "process-order", "index.mjs");
    expect(await Bun.file(handler).text()).toContain("SQSEvent");
    expect(await Bun.file(join(project.folder, "HANDOFF.md")).text()).toContain('# Technical handoff for "Orders"');
    expect(await Bun.file(join(project.folder, "code", "orders", "HANDOFF.md")).text()).toContain("# SQS");
    await writeFile(handler, "export const handler = async () => ({ batchItemFailures: [] });\n");
    await saveDiagram(uow, project.id, { ...orderPipeline(), name: "Orders v2" });
    expect(await Bun.file(handler).text()).toBe("export const handler = async () => ({ batchItemFailures: [] });\n");
    expect(await Bun.file(join(project.folder, "terraform", "main.tf")).text()).toMatch(/source_dir += "\$\{path\.module\}\/\$\{var\.code_dir\}\/process-order"/);
  });

  test("the API serves the handoff, opens a block folder and zips docs plus code", async () => {
    const { uow, project } = await setup();
    const opener = new RecordingOpener();
    const app = createApp(uow, { log: false, handoff: { files: new FileHandoffBundle(), opener } });
    const handoff = (await (await app.request(`/api/projects/${project.id}/handoff`)).json()) as HandoffResponse;
    const worker = handoff.blocks.find((b) => b.slug === "process-order");
    expect(worker).toMatchObject({ mode: "code", placeholder: true, entryFile: "index.mjs", folder: join(project.folder, "code", "process-order") });
    const opened = (await (await app.request(`/api/projects/${project.id}/handoff/worker/open`, { method: "POST" })).json()) as OpenFolderResponse;
    expect(opened.opened).toBe(join(project.folder, "code", "process-order"));
    expect(opener.opened).toEqual([opened.opened]);
    expect((await app.request(`/api/projects/${project.id}/handoff/nope/open`, { method: "POST" })).status).toBe(404);
    const zip = await app.request(`/api/projects/${project.id}/handoff.zip`);
    expect(zip.headers.get("content-type")).toBe("application/zip");
    expect(zip.headers.get("content-disposition")).toContain('filename="orders-entrega.zip"');
    const text = new TextDecoder().decode(await zip.arrayBuffer());
    expect(text).toContain("orders-entrega/HANDOFF.md");
    expect(text).toContain("orders-entrega/code/process-order/index.mjs");
    expect(text).not.toContain(".bifrost-code.json");
  });

  test("a deploy run packages its own copy of the code folder", async () => {
    const { project } = await setup();
    const workspace = new FileDeployWorkspace();
    const run = await workspace.createRun(project.folder, "run-1", generateTerraform(orderPipeline(), { projectName: "Orders" }).files);
    expect(await readdir(join(run, "code", "process-order"))).toContain("index.mjs");
    expect(await Bun.file(join(run, "zz_bifrost_code.auto.tfvars")).text()).toContain('code_dir = "code"');
  });
});
