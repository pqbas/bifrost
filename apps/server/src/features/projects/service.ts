import { randomUUID } from "node:crypto";
import { InvalidInput, InvalidState } from "#server/shared/errors.js";
import type { Repositories, UnitOfWork } from "#server/shared/uow.js";
import { newDiagram, nullIfMissing, type Diagram } from "#server/shared/diagram.js";
import type { TemplateCatalog } from "../templates/domain.js";
import { regenerateArtifacts } from "../artifacts/services/regenerate.js";
import {
  LEGACY_PROJECT_NAME,
  ensureCanDelete,
  ensureNameIsFree,
  firstFreeName,
  sameDiagramContent,
  summarize,
  type CloudFootprint,
  type LegacyDiagramSource,
  type Project,
  NO_REPOS,
  type ProjectActivity,
  type ProjectDeployments,
  type ProjectRepos,
  type ProjectSummary,
  NEVER_CHECKED,
} from "./domain.js";

type Clock = () => Date;
const systemClock: Clock = () => new Date();

const savedDiagramOrNull = (tx: Repositories, id: string): Promise<Diagram | null> =>
  tx.diagrams.get(id).catch(nullIfMissing);

const cloudOf = async (deployments: ProjectDeployments, project: Project): Promise<CloudFootprint> => ({
  ...(await deployments.footprint(project)),
  busy: deployments.isBusy(project.id),
});

const activityOf = async (deployments: ProjectDeployments, repos: ProjectRepos, project: Project): Promise<ProjectActivity> => {
  const [lastRun, repo] = await Promise.all([deployments.lastRun(project).catch(() => null), repos.repo(project).catch(() => null)]);
  return { lastRun, repo };
};

export async function listProjects(uow: UnitOfWork, deployments: ProjectDeployments, repos: ProjectRepos = NO_REPOS): Promise<ProjectSummary[]> {
  return uow.run(async (tx) => {
    const projects = await tx.projects.list();
    const summaries = await Promise.all(
      projects.map(async (p) => {
        const diagram = await savedDiagramOrNull(tx, p.id);
        const [cloud, activity, sync, stack] = await Promise.all([
          cloudOf(deployments, p),
          activityOf(deployments, repos, p),
          deployments.sync(p, diagram ?? newDiagram()).catch(() => NEVER_CHECKED),
          deployments.stack(p, diagram ?? newDiagram()).catch(() => null),
        ]);
        return summarize(p, diagram, cloud, activity, sync, stack);
      }),
    );
    return summaries.sort((a, b) => b.editedAt.localeCompare(a.editedAt));
  });
}

export async function getProject(uow: UnitOfWork, id: string): Promise<Project> {
  return uow.run((tx) => tx.projects.get(id));
}

export async function createProject(uow: UnitOfWork, name: string, now: Clock = systemClock): Promise<Project> {
  return uow.run(async (tx) => {
    ensureNameIsFree(await tx.projects.list(), name);
    const at = now().toISOString();
    return tx.projects.add({ id: randomUUID(), name, createdAt: at, updatedAt: at });
  });
}

export async function createProjectFromTemplate(
  uow: UnitOfWork,
  templates: TemplateCatalog,
  name: string,
  templateId: string,
  now: Clock = systemClock,
): Promise<Project> {
  const template = await templates.get(templateId);
  if (!template) throw new InvalidInput(`unknown template ${templateId}`);
  return uow.run(async (tx) => {
    ensureNameIsFree(await tx.projects.list(), name);
    const at = now().toISOString();
    const created = await tx.projects.add({ id: randomUUID(), name, createdAt: at, updatedAt: at });
    const diagram: Diagram = structuredClone({ ...template.diagram, name, updatedAt: at });
    await tx.diagrams.update(created.id, diagram);
    await regenerateArtifacts(tx, created.id, name, diagram);
    return created;
  });
}

export async function renameProject(uow: UnitOfWork, id: string, name: string, now: Clock = systemClock): Promise<Project> {
  return uow.run(async (tx) => {
    const project = await tx.projects.get(id);
    ensureNameIsFree(await tx.projects.list(), name, id);
    const renamed: Project = { ...project, name, updatedAt: now().toISOString() };
    await tx.projects.update(renamed);
    const diagram = await savedDiagramOrNull(tx, id);
    if (diagram) await regenerateArtifacts(tx, id, name, diagram);
    return renamed;
  });
}

export async function deleteProject(uow: UnitOfWork, deployments: ProjectDeployments, id: string, confirmation: string | null = null): Promise<void> {
  await deployments.withoutChecks(id, () =>
    uow.run(async (tx) => {
      const project = await tx.projects.get(id);
      ensureCanDelete(project, await cloudOf(deployments, project), confirmation);
      await tx.projects.remove(id);
    }),
  );
}

export type LegacyImport = { status: "none" } | { status: "imported" | "already-imported"; project: Project };

export async function importLegacyDiagram(uow: UnitOfWork, source: LegacyDiagramSource, now: Clock = systemClock): Promise<LegacyImport> {
  const legacy = await source.read();
  if (!legacy) return { status: "none" };

  const existing = await uow.run(async (tx) => {
    for (const project of await tx.projects.list()) {
      const diagram = await savedDiagramOrNull(tx, project.id);
      if (diagram && sameDiagramContent(diagram, legacy)) return project;
    }
    return null;
  });

  const project =
    existing ??
    (await uow.run(async (tx) => {
      const projects = await tx.projects.list();
      const name = firstFreeName(projects, LEGACY_PROJECT_NAME);
      const at = now().toISOString();
      const created = await tx.projects.add({ id: randomUUID(), name, createdAt: at, updatedAt: at });
      const diagram: Diagram = { ...legacy, updatedAt: legacy.updatedAt ?? at };
      await tx.diagrams.update(created.id, diagram);
      await regenerateArtifacts(tx, created.id, name, diagram);
      return created;
    }));

  const copy = await uow.run((tx) => savedDiagramOrNull(tx, project.id));
  if (!copy || !sameDiagramContent(copy, legacy)) throw new InvalidState(`legacy diagram copy into project ${project.id} could not be verified`);
  await source.archive();
  return { status: existing ? "already-imported" : "imported", project };
}
