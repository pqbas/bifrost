import type { Hono } from "hono";
import { API, DELETE_CONFIRM_PARAM } from "@bifrost/shared";
import { idParam, readJsonBody } from "#server/http-input.js";
import type { UnitOfWork } from "#server/shared/uow.js";
import type { TemplateCatalog } from "../templates/domain.js";
import { NO_REPOS, type ProjectDeployments, type ProjectRepos } from "./domain.js";
import { parseCreateBody, parseNameBody, toListOut, toProjectOut } from "./schemas.js";
import { createProject, createProjectFromTemplate, deleteProject, getProject, listProjects, renameProject } from "./service.js";

export function projectRoutes(
  app: Hono,
  uow: UnitOfWork,
  projectsRoot: string,
  templates: TemplateCatalog,
  deployments: ProjectDeployments,
  repos: ProjectRepos = NO_REPOS,
): void {
  app.get(API.projects, async (c) => c.json(toListOut(projectsRoot, await listProjects(uow, deployments, repos))));
  app.post(API.projects, async (c) => {
    const { name, template } = parseCreateBody(await readJsonBody(c));
    const project = template ? await createProjectFromTemplate(uow, templates, name, template) : await createProject(uow, name);
    return c.json(toProjectOut(project), 201);
  });
  app.get(API.project(":id"), async (c) => c.json(toProjectOut(await getProject(uow, idParam(c)))));
  app.patch(API.project(":id"), async (c) => {
    const { name } = parseNameBody(await readJsonBody(c));
    return c.json(toProjectOut(await renameProject(uow, idParam(c), name)));
  });
  app.delete(API.project(":id"), async (c) => {
    await deleteProject(uow, deployments, idParam(c), c.req.query(DELETE_CONFIRM_PARAM) ?? null);
    return c.body(null, 204);
  });
}
