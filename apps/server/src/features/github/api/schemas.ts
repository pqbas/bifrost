import {
  COLLABORATOR_PERMISSIONS,
  DEFAULT_COLLABORATOR_PERMISSION,
  GITHUB_DESCRIPTION_MAX,
  GITHUB_LOGIN_PATTERN,
  GITHUB_REPO_PATTERN,
  type CollaboratorPermission,
  type PublishRequest,
} from "@bifrost/shared";
import { InvalidInput } from "../../../shared/errors.js";

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function onlyKeys(input: Record<string, unknown>, keys: string[]): void {
  const extra = Object.keys(input).find((k) => !keys.includes(k));
  if (extra) throw new InvalidInput(`unknown field ${extra}`);
}

const trimmed = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

export function loginParam(value: unknown, field = "username"): string {
  const login = trimmed(value).replace(/^@/, "");
  if (!GITHUB_LOGIN_PATTERN.test(login)) throw new InvalidInput(`${field} debe ser un usuario de GitHub válido (letras, números y guiones)`);
  return login;
}

export function parsePublishBody(input: unknown): PublishRequest {
  if (!isRecord(input)) throw new InvalidInput("body must be an object");
  onlyKeys(input, ["owner", "name", "visibility", "description"]);
  const owner = loginParam(input.owner, "owner");
  const name = trimmed(input.name);
  if (!GITHUB_REPO_PATTERN.test(name)) throw new InvalidInput("el nombre del repositorio solo admite letras, números, puntos, guiones y guiones bajos (máximo 100)");
  if (input.visibility !== "private" && input.visibility !== "public") throw new InvalidInput('visibility must be "private" or "public"');
  const description = trimmed(input.description).replace(/\s+/g, " ");
  if (description.length > GITHUB_DESCRIPTION_MAX) throw new InvalidInput(`la descripción admite hasta ${GITHUB_DESCRIPTION_MAX} caracteres`);
  return { owner, name, visibility: input.visibility, ...(description ? { description } : {}) };
}

export function parseInviteBody(input: unknown): { username: string; permission: CollaboratorPermission } {
  if (!isRecord(input)) throw new InvalidInput("body must be an object");
  onlyKeys(input, ["username", "permission"]);
  const permission = input.permission ?? DEFAULT_COLLABORATOR_PERMISSION;
  if (!(COLLABORATOR_PERMISSIONS as readonly unknown[]).includes(permission))
    throw new InvalidInput(`permission must be one of ${COLLABORATOR_PERMISSIONS.join(", ")}`);
  return { username: loginParam(input.username), permission: permission as CollaboratorPermission };
}

export function invitationParam(value: string | undefined): string {
  if (!value || !/^\d+$/.test(value)) throw new InvalidInput("invitation id is invalid");
  return value;
}
