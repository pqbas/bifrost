import { describe, expect, test } from "bun:test";
import { listProjects } from "../../../src/features/projects/service.js";
import type { ProjectRepos } from "../../../src/features/projects/domain.js";
import { FakeProjectDeployments, FakeProjectRepository, FakeUnitOfWork, project } from "../../fakes.js";

describe("project list activity", () => {
  test("each project reports its last run and linked repo, or null", async () => {
    const uow = new FakeUnitOfWork(new FakeProjectRepository([project("live", "Orders"), project("idle", "Draft")]));
    const deployments = new FakeProjectDeployments();
    deployments.runs.set("live", { kind: "deploy", status: "succeeded", at: "2026-12-01T10:00:00.000Z" });
    const repos: ProjectRepos = {
      repo: async (p) => (p.id === "live" ? { owner: "acme", name: "orders", url: "https://github.com/acme/orders" } : null),
    };
    const byId = new Map((await listProjects(uow, deployments, repos)).map((s) => [s.project.id, s]));
    expect(byId.get("live")?.lastRun).toEqual({ kind: "deploy", status: "succeeded", at: "2026-12-01T10:00:00.000Z" });
    expect(byId.get("live")?.repo).toEqual({ owner: "acme", name: "orders", url: "https://github.com/acme/orders" });
    expect(byId.get("idle")?.lastRun).toBeNull();
    expect(byId.get("idle")?.repo).toBeNull();
  });

  test("a failing repo lookup leaves the repo empty instead of failing the list", async () => {
    const uow = new FakeUnitOfWork(new FakeProjectRepository([project("live", "Orders")]));
    const repos: ProjectRepos = { repo: async () => Promise.reject(new Error("broken link file")) };
    const [summary] = await listProjects(uow, new FakeProjectDeployments(), repos);
    expect(summary?.repo).toBeNull();
  });
});
