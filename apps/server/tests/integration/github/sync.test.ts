import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GITHUB_API, type CollaboratorsResponse, type ErrorResponse, type GitHubOwnersResponse, type GitHubStatusResponse } from "@bifrost/shared";
import { FileDeployWorkspace } from "../../../src/features/deploy/adapters/workspace.js";
import { saveDiagram } from "../../../src/features/diagram/services/diagram.js";
import { orderPipeline } from "../../fixtures.js";
import { git, json, setup, type SyncBody } from "./helpers.js";

let dir = "";
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "bifrost-github-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const HANDLER = "code/process-order/index.mjs";

describe("publish to GitHub", () => {
  test("creates the repo with code, docs, Terraform, README and .gitignore, and never commits deploy/", async () => {
    const ctx = await setup(dir);
    const folder = ctx.project.folder;
    await mkdir(join(folder, "deploy", "runs", "r1"), { recursive: true });
    await writeFile(join(folder, "deploy", "terraform.tfstate"), '{"secret":"state"}');
    await writeFile(join(folder, "deploy", "settings.json"), "{}");
    await writeFile(join(folder, "deploy", "runs", "r1", "plan.tfplan"), "plan");
    await writeFile(join(folder, "code", "process-order", ".env"), "API_KEY=nope\n");

    const owners = (await (await ctx.app.request(GITHUB_API.owners(ctx.project.id))).json()) as GitHubOwnersResponse;
    expect(owners.owners.map((o) => o.login)).toEqual(["maria-dev", "acme-labs"]);

    const res = await ctx.publish({ owner: "maria-dev", name: "orders", visibility: "private", description: "Pedidos" });
    expect(res.status).toBe(201);
    const published = (await res.json()) as GitHubStatusResponse;
    expect(published.repo).toMatchObject({ owner: "maria-dev", name: "orders", visibility: "private", branch: "main" });
    expect(published.sync).toMatchObject({ ahead: 0, behind: 0, bifrostChanges: [], otherChanges: [] });
    expect(published.sync?.lastPush).not.toBeNull();

    const clone = await ctx.engineerClone();
    const tracked = (await git(ctx.env, clone, "ls-files")).trim().split("\n");
    expect(tracked).toEqual(expect.arrayContaining([".gitignore", "README.md", "HANDOFF.md", HANDLER, "code/process-order/HANDOFF.md", "code/.bifrost-code.json", "terraform/main.tf"]));
    expect(tracked.filter((f) => f.startsWith("deploy/") || f.endsWith(".tfstate") || f.endsWith(".env") || f === "project.json" || f === "diagram.json")).toEqual([]);
    const gitignore = await Bun.file(join(clone, ".gitignore")).text();
    for (const rule of ["/deploy/", "*.tfstate", "*.tfplan", ".terraform/", ".env", "node_modules/", "dist/"]) expect(gitignore).toContain(rule);
    expect(await Bun.file(join(clone, "README.md")).text()).toContain("[`HANDOFF.md`](HANDOFF.md)");

    const again = await ctx.publish();
    expect(again.status).toBe(409);
  });

  test("rejects invalid repo names before touching GitHub", async () => {
    const ctx = await setup(dir);
    const res = await ctx.publish({ owner: "maria-dev", name: "no spaces allowed", visibility: "private" });
    expect(res.status).toBe(400);
    expect(await Bun.file(join(ctx.project.folder, ".git")).exists()).toBe(false);
    expect(await readdir(join(dir, "remotes")).catch(() => [])).toEqual([]);
  });
});

describe("collaborators", () => {
  test("invites by username with write by default, lists pending invites and collaborators, and cancels", async () => {
    const ctx = await setup(dir);
    await ctx.publish();
    const path = GITHUB_API.collaborators(ctx.project.id);
    const invited = (await (await ctx.app.request(path, json({ username: "@ana-dev" }))).json()) as CollaboratorsResponse;
    expect(invited.invitations).toEqual([expect.objectContaining({ login: "ana-dev", permission: "push" })]);
    expect(invited.collaborators).toEqual([{ login: "maria-dev", permission: "admin" }]);

    await ctx.app.request(path, json({ username: "luis", permission: "pull" }));
    await ctx.host.acceptInvitation("maria-dev", "orders", "luis");
    const listed = (await (await ctx.app.request(path)).json()) as CollaboratorsResponse;
    expect(listed.collaborators).toContainEqual({ login: "luis", permission: "pull" });

    const bad = await ctx.app.request(path, json({ username: "not a user" }));
    expect(bad.status).toBe(400);
    const self = await ctx.app.request(path, json({ username: "maria-dev" }));
    expect(self.status).toBe(400);

    const id = invited.invitations[0]?.id ?? "";
    const cancelled = (await (await ctx.app.request(GITHUB_API.invitation(ctx.project.id, id), { method: "DELETE" })).json()) as CollaboratorsResponse;
    expect(cancelled.invitations).toEqual([]);
    const removed = (await (await ctx.app.request(GITHUB_API.collaborator(ctx.project.id, "luis"), { method: "DELETE" })).json()) as CollaboratorsResponse;
    expect(removed.collaborators.map((c) => c.login)).toEqual(["maria-dev"]);
  });
});

describe("keeping the project in sync", () => {
  test("pulls the engineer's code into code/, keeps it on the next save and deploys it", async () => {
    const ctx = await setup(dir);
    await ctx.publish();
    const clone = await ctx.engineerClone();
    const engineerCode = "export const handler = async () => ({ batchItemFailures: [], engineer: true });\n";
    await ctx.engineerPush(clone, HANDLER, engineerCode);

    expect((await ctx.status()).sync).toMatchObject({ behind: 1, ahead: 0 });
    const res = await ctx.pull();
    expect(res.status).toBe(200);
    const body = (await res.json()) as SyncBody;
    expect(body.files).toEqual([HANDLER]);
    expect(body.status.sync).toMatchObject({ behind: 0 });
    expect(body.status.sync?.lastPull).not.toBeNull();

    const local = join(ctx.project.folder, HANDLER);
    expect(await Bun.file(local).text()).toBe(engineerCode);
    await saveDiagram(ctx.uow, ctx.project.id, { ...orderPipeline(), name: "Orders v2" });
    expect(await Bun.file(local).text()).toBe(engineerCode);

    const workspace = new FileDeployWorkspace();
    const run = await workspace.createRun(ctx.project.folder, "run-1", [{ name: "main.tf", content: 'variable "code_dir" {}\n', ranges: [] }]);
    expect(await Bun.file(join(run, HANDLER)).text()).toBe(engineerCode);
    expect(await Bun.file(join(run, ".git")).exists()).toBe(false);
  });

  test("pushes regenerated docs and leaves non-Bifrost local edits out", async () => {
    const ctx = await setup(dir);
    await ctx.publish();
    const renamed = orderPipeline();
    renamed.nodes = renamed.nodes.map((n) => (n.id === "queue" ? { ...n, name: "Orders queue renamed" } : n));
    await saveDiagram(ctx.uow, ctx.project.id, renamed);
    await writeFile(join(ctx.project.folder, HANDLER), "export const handler = async () => 'local';\n");

    const before = (await ctx.status()).sync;
    expect(before?.bifrostChanges).toContain("HANDOFF.md");
    expect(before?.otherChanges).toEqual([HANDLER]);

    const res = await ctx.push();
    expect(res.status).toBe(200);
    const body = (await res.json()) as SyncBody;
    expect(body.files).toContain("HANDOFF.md");
    expect(body.status.sync).toMatchObject({ ahead: 0, behind: 0, bifrostChanges: [], otherChanges: [HANDLER] });

    const clone = await ctx.engineerClone();
    expect(await Bun.file(join(clone, "HANDOFF.md")).text()).toContain("Orders queue renamed");
    expect(await Bun.file(join(clone, HANDLER)).text()).not.toContain("local");

    const nothing = (await (await ctx.push()).json()) as SyncBody;
    expect(nothing.message).toContain("No hay nada nuevo");
  });

  test("refuses to push while the team has changes Bifrost has not pulled", async () => {
    const ctx = await setup(dir);
    await ctx.publish();
    await ctx.engineerPush(await ctx.engineerClone(), HANDLER, "export const handler = async () => 1;\n");
    const res = await ctx.push();
    expect(res.status).toBe(409);
    expect(((await res.json()) as ErrorResponse).error).toContain("Traer cambios");
  });

  test("a conflict on engineer code stops with a clear message and loses nothing", async () => {
    const ctx = await setup(dir);
    await ctx.publish();
    const engineerCode = "export const handler = async () => 'engineer';\n";
    const localCode = "export const handler = async () => 'local';\n";
    await ctx.engineerPush(await ctx.engineerClone(), HANDLER, engineerCode);
    await writeFile(join(ctx.project.folder, HANDLER), localCode);

    const res = await ctx.pull();
    expect(res.status).toBe(409);
    const error = ((await res.json()) as ErrorResponse).error;
    expect(error).toContain(HANDLER);
    expect(error).toContain("No se cambió nada");

    expect(await Bun.file(join(ctx.project.folder, HANDLER)).text()).toBe(localCode);
    expect(await Bun.file(join(ctx.project.folder, ".git", "MERGE_HEAD")).exists()).toBe(false);
    expect(await git(ctx.env, ctx.project.folder, "show", `origin/main:${HANDLER}`)).toBe(engineerCode);
    const fresh = await ctx.engineerClone("engineer-2");
    expect(await Bun.file(join(fresh, HANDLER)).text()).toBe(engineerCode);
  });

  test("a conflict only on generated docs resolves with Bifrost's version", async () => {
    const ctx = await setup(dir);
    await ctx.publish();
    await ctx.engineerPush(await ctx.engineerClone(), "HANDOFF.md", "edited by hand\n");
    const renamed = orderPipeline();
    renamed.nodes = renamed.nodes.map((n) => (n.id === "worker" ? { ...n, name: "Process order fast" } : n));
    await saveDiagram(ctx.uow, ctx.project.id, renamed);
    expect((await ctx.push()).status).toBe(409);

    const res = await ctx.pull();
    expect(res.status).toBe(200);
    const doc = await Bun.file(join(ctx.project.folder, "HANDOFF.md")).text();
    expect(doc).not.toContain("edited by hand");
    expect(doc).toContain("Process order fast");
    expect((await ctx.push()).status).toBe(200);
  });
});
