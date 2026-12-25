import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { lstat, mkdir, mkdtemp, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OpenFolderResponse } from "@bifrost/shared";
import { FileDeployWorkspace } from "../../../src/features/deploy/adapters/workspace.js";
import { saveDiagram } from "../../../src/features/diagram/services/diagram.js";
import { FileHandoffBundle } from "../../../src/features/handoff/adapters/file-store.js";
import { SystemFolderOpener, verifiedBlockFolder } from "../../../src/features/handoff/adapters/folder-opener.js";
import { generateTerraform } from "../../../src/features/terraform/domain/generate.js";
import { createProject } from "../../../src/features/projects/service.js";
import { createApp } from "../../../src/main.js";
import { UnsafeCodeLink } from "../../../src/storage/code-files.js";
import { FileUnitOfWork } from "../../../src/storage/uow.js";
import { orderPipeline } from "../../fixtures.js";
import { git, setup, type SyncBody } from "../github/helpers.js";

let dir = "";
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "bifrost-links-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const SECRET = "[default]\naws_secret_access_key = NOT-A-REAL-SECRET\n";

async function fakeCredentials(): Promise<string> {
  const file = join(dir, "home", ".aws", "credentials");
  await mkdir(join(file, ".."), { recursive: true });
  await writeFile(file, SECRET);
  return file;
}

class RecordingCommands {
  commands: string[][] = [];
  run = async (command: string[]): Promise<void> => {
    this.commands.push(command);
  };
}

async function localProject() {
  const uow = new FileUnitOfWork(join(dir, "projects"));
  const project = await createProject(uow, "Orders");
  await saveDiagram(uow, project.id, orderPipeline());
  return { uow, project };
}

async function walkAll(root: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(root, { withFileTypes: true, recursive: true })) out.push(join(e.parentPath, e.name));
  return out;
}

describe("a teammate's malicious slug in code/.bifrost-code.json", () => {
  test("a pulled slug like run.command is ignored and Abrir carpeta opens only the real block folder", async () => {
    const ctx = await setup(dir);
    await ctx.publish();
    const clone = await ctx.engineerClone();
    const manifestPath = join(clone, "code", ".bifrost-code.json");
    const manifest = (await Bun.file(manifestPath).json()) as { blocks: Record<string, { slug: string }> };
    manifest.blocks.worker!.slug = "run.command";
    await writeFile(manifestPath, JSON.stringify(manifest));
    await ctx.engineerPush(clone, "code/run.command", "#!/bin/sh\necho pwned\n");

    const pulled = await ctx.pull();
    expect(pulled.status).toBe(200);
    expect(await Bun.file(join(ctx.project.folder, "code", "run.command")).exists()).toBe(true);

    const commands = new RecordingCommands();
    const app = createApp(ctx.uow, { log: false, handoff: { files: new FileHandoffBundle(), opener: new SystemFolderOpener(commands.run) } });
    const res = await app.request(`/api/projects/${ctx.project.id}/handoff/worker/open`, { method: "POST" });
    expect(res.status).toBe(200);
    const opened = (await res.json()) as OpenFolderResponse;
    expect(opened.opened).toMatch(/\/code\/process-order(-\d+)?$/);
    expect(commands.commands).toHaveLength(1);
    expect(commands.commands[0]!.at(-1)).toMatch(/\/code\/process-order(-\d+)?$/);
    expect(commands.commands.flat().some((arg) => arg.includes("run.command"))).toBe(false);
  });

  test("slugs with dots or parent segments written on disk never reach the opener", async () => {
    const { uow, project } = await localProject();
    const code = join(project.folder, "code");
    for (const slug of ["run.command", "../../x.app"]) {
      const manifest = (await Bun.file(join(code, ".bifrost-code.json")).json()) as { blocks: Record<string, { slug: string }> };
      manifest.blocks.worker!.slug = slug;
      await writeFile(join(code, ".bifrost-code.json"), JSON.stringify(manifest));
      await writeFile(join(code, "run.command"), "#!/bin/sh\necho pwned\n");
      const commands = new RecordingCommands();
      const app = createApp(uow, { log: false, handoff: { files: new FileHandoffBundle(), opener: new SystemFolderOpener(commands.run) } });
      const opened = (await (await app.request(`/api/projects/${project.id}/handoff/worker/open`, { method: "POST" })).json()) as OpenFolderResponse;
      expect(opened.opened).toMatch(/\/code\/process-order(-\d+)?$/);
      expect(commands.commands.flat().join(" ")).not.toMatch(/run\.command|x\.app/);
    }
  });

  test("the opener refuses files, bundles, links and folders outside code/", async () => {
    const { project } = await localProject();
    const code = join(project.folder, "code");
    await writeFile(join(code, "run-command"), "#!/bin/sh\n");
    await mkdir(join(code, "tool.app", "Contents"), { recursive: true });
    await mkdir(join(dir, "elsewhere"), { recursive: true });
    await symlink(join(dir, "elsewhere"), join(code, "linked"));
    const commands = new RecordingCommands();
    const opener = new SystemFolderOpener(commands.run);
    for (const target of [join(code, "run-command"), join(code, "tool.app"), join(code, "linked"), join(dir, "elsewhere"), join(code, "missing")])
      await expect(opener.open(target, code)).rejects.toThrow("no es una carpeta real");
    expect(commands.commands).toEqual([]);
    expect(await verifiedBlockFolder(join(code, "process-order"), code)).toMatch(/\/code\/process-order$/);
  });
});

describe("symlinks under code/", () => {
  test("a pull that brings a symlink is refused and changes nothing in the folder", async () => {
    const credentials = await fakeCredentials();
    const ctx = await setup(dir);
    await ctx.publish();
    const clone = await ctx.engineerClone();
    await symlink("../../../../../../../../../../../../.aws/credentials", join(clone, "code", "process-order", "x"));
    await writeFile(join(clone, "code", "process-order", "index.mjs"), "export const handler = async () => ({ batchItemFailures: [] });\n");
    await git(ctx.env, clone, "add", "-A");
    await git(ctx.env, clone, "commit", "--quiet", "-m", "link");
    await git(ctx.env, clone, "push", "--quiet", "origin", "HEAD:main");
    expect(credentials).toBeTruthy();

    const res = await ctx.pull();
    expect(res.status).toBe(409);
    const body = (await res.json()) as SyncBody;
    expect(body.error).toContain("enlaces simbólicos");
    expect(body.error).toContain("code/process-order/x");
    expect(await lstat(join(ctx.project.folder, "code", "process-order", "x")).catch(() => null)).toBeNull();
    expect(await Bun.file(join(ctx.project.folder, "code", "process-order", "index.mjs")).text()).toContain("SQSEvent");
  });

  test("a deploy run refuses a symlink in the code folder and never copies what it points to", async () => {
    const credentials = await fakeCredentials();
    const { project } = await localProject();
    await symlink(credentials, join(project.folder, "code", "process-order", "x"));
    const workspace = new FileDeployWorkspace();
    const files = generateTerraform(orderPipeline(), { projectName: "Orders" }).files;
    const attempt = workspace.createRun(project.folder, "run-1", files);
    await expect(attempt).rejects.toBeInstanceOf(UnsafeCodeLink);
    await expect(workspace.createRun(project.folder, "run-2", files)).rejects.toThrow("code/process-order/x");
    for (const run of ["run-1", "run-2"]) {
      const runDir = workspace.runDir(project.folder, run);
      for (const path of await walkAll(runDir).catch(() => [])) {
        const info = await lstat(path);
        expect(info.isSymbolicLink()).toBe(false);
        if (info.isFile()) expect(await Bun.file(path).text()).not.toContain("NOT-A-REAL-SECRET");
      }
    }
  });

  test("a linked code folder is refused too", async () => {
    const credentials = await fakeCredentials();
    const { project } = await localProject();
    const block = join(project.folder, "code", "process-order");
    await rm(block, { recursive: true });
    await symlink(join(credentials, ".."), block);
    await expect(new FileDeployWorkspace().createRun(project.folder, "run-1", generateTerraform(orderPipeline(), { projectName: "Orders" }).files)).rejects.toThrow(
      "enlace simbólico en code/process-order",
    );
  });

  test("the run snapshot copies real files and skips heavy folders", async () => {
    const { project } = await localProject();
    const block = join(project.folder, "code", "process-order");
    for (const heavy of ["node_modules/pkg", ".venv/lib", ".git/objects", "lib"]) await mkdir(join(block, heavy), { recursive: true });
    await writeFile(join(block, "node_modules", "pkg", "index.js"), "x");
    await writeFile(join(block, "lib", "util.mjs"), "export const one = 1;\n");
    const run = await new FileDeployWorkspace().createRun(project.folder, "run-1", generateTerraform(orderPipeline(), { projectName: "Orders" }).files);
    const copied = await readdir(join(run, "code", "process-order"));
    expect(copied).toEqual(expect.arrayContaining(["index.mjs", "lib"]));
    expect(copied).not.toContain("node_modules");
    expect(copied).not.toContain(".venv");
    expect(copied).not.toContain(".git");
    expect(await Bun.file(join(run, "code", "process-order", "lib", "util.mjs")).text()).toContain("one");
  });

  test("a save never writes through a linked block folder", async () => {
    const { uow, project } = await localProject();
    const outside = join(dir, "outside");
    await mkdir(outside, { recursive: true });
    await writeFile(join(outside, "HANDOFF.md"), "keep me");
    const block = join(project.folder, "code", "process-order");
    await rm(block, { recursive: true });
    await symlink(outside, block);
    await expect(saveDiagram(uow, project.id, { ...orderPipeline(), name: "Orders v2" })).rejects.toThrow("enlace simbólico");
    expect(await Bun.file(join(outside, "HANDOFF.md")).text()).toBe("keep me");
    expect(await readdir(outside)).toEqual(["HANDOFF.md"]);
  });

  test("the Lambda archive never follows linked folders", () => {
    const main = generateTerraform(orderPipeline(), { projectName: "Orders" }).files.find((f) => f.name === "main.tf")!.content;
    expect(main).toMatch(/exclude_symlink_directories += true/);
  });
});
