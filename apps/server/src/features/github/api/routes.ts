import type { Hono } from "hono";
import { GITHUB_API, GITHUB_FETCH_PARAM } from "@bifrost/shared";
import { idParam, readJsonBody } from "../../../http-input.js";
import type { GitHubDeps } from "../services/context.js";
import { cancelInvitation, inviteCollaborator, listCollaborators, removeCollaborator } from "../services/collaborators.js";
import { publish } from "../services/publish.js";
import { getStatus, listOwners } from "../services/status.js";
import { pullChanges, pushChanges } from "../services/sync.js";
import { invitationParam, loginParam, parseInviteBody, parsePublishBody } from "./schemas.js";

export function githubRoutes(app: Hono, deps: GitHubDeps): void {
  app.get(GITHUB_API.status(":id"), async (c) => c.json(await getStatus(deps, idParam(c), c.req.query(GITHUB_FETCH_PARAM) === "1")));
  app.get(GITHUB_API.owners(":id"), async (c) => c.json(await listOwners(deps)));
  app.post(GITHUB_API.publish(":id"), async (c) => c.json(await publish(deps, idParam(c), parsePublishBody(await readJsonBody(c))), 201));
  app.post(GITHUB_API.pull(":id"), async (c) => c.json(await pullChanges(deps, idParam(c))));
  app.post(GITHUB_API.push(":id"), async (c) => c.json(await pushChanges(deps, idParam(c))));
  app.get(GITHUB_API.collaborators(":id"), async (c) => c.json(await listCollaborators(deps, idParam(c))));
  app.post(GITHUB_API.collaborators(":id"), async (c) => {
    const { username, permission } = parseInviteBody(await readJsonBody(c));
    return c.json(await inviteCollaborator(deps, idParam(c), username, permission));
  });
  app.delete(GITHUB_API.collaborator(":id", ":login"), async (c) => c.json(await removeCollaborator(deps, idParam(c), loginParam(c.req.param("login")))));
  app.delete(GITHUB_API.invitation(":id", ":invitationId"), async (c) =>
    c.json(await cancelInvitation(deps, idParam(c), invitationParam(c.req.param("invitationId")))),
  );
}
