import { describe, expect, test } from "bun:test";
import { deleteProject, listProjects } from "../../../src/features/projects/service.js";
import { Conflict } from "../../../src/shared/errors.js";
import { FakeProjectDeployments, FakeProjectRepository, FakeUnitOfWork, project } from "../../fakes.js";

function setup() {
  const uow = new FakeUnitOfWork(new FakeProjectRepository([project("live", "Orders"), project("idle", "Draft")]));
  const deployments = new FakeProjectDeployments();
  deployments.footprints.set("live", { resources: 7, account: "123456789012", region: "us-east-1", gcp: null });
  return { uow, deployments };
}

describe("deleting a project with deployed resources", () => {
  test("the list reports each project's cloud footprint", async () => {
    const { uow, deployments } = setup();
    deployments.busy.add("idle");
    const byId = new Map((await listProjects(uow, deployments)).map((s) => [s.project.id, s.cloud]));
    expect(byId.get("live")).toEqual({ resources: 7, account: "123456789012", region: "us-east-1", gcp: null, busy: false });
    expect(byId.get("idle")).toEqual({ resources: 0, account: null, region: null, gcp: null, busy: true });
  });

  test("a project without deployed resources is deleted without confirmation", async () => {
    const { uow, deployments } = setup();
    await deleteProject(uow, deployments, "idle");
    expect(uow.projects.stored.has("idle")).toBe(false);
  });

  test("a deployed project is refused without the typed name, naming count, account and region", async () => {
    const { uow, deployments } = setup();
    const refused = deleteProject(uow, deployments, "live");
    await expect(refused).rejects.toBeInstanceOf(Conflict);
    await expect(refused).rejects.toThrow(/7 deployed resources in AWS \(account 123456789012, region us-east-1\)/);
    await expect(deleteProject(uow, deployments, "live", "orders")).rejects.toBeInstanceOf(Conflict);
    expect(uow.projects.stored.has("live")).toBe(true);
  });

  test("a deployed project is deleted when the confirmation matches its name", async () => {
    const { uow, deployments } = setup();
    await deleteProject(uow, deployments, "live", "  Orders ");
    expect(uow.projects.stored.has("live")).toBe(false);
  });

  test("deletion is refused while a deploy operation runs, even with the typed name", async () => {
    const { uow, deployments } = setup();
    deployments.busy.add("live");
    deployments.busy.add("idle");
    await expect(deleteProject(uow, deployments, "live", "Orders")).rejects.toThrow(/deploy operation is in progress/);
    await expect(deleteProject(uow, deployments, "idle")).rejects.toBeInstanceOf(Conflict);
    expect(uow.projects.stored.size).toBe(2);
  });
});
