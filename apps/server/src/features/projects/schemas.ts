import { hasForbiddenNameChars, type ProjectListResponse, type ProjectResponse, type ProjectSummaryResponse } from "@bifrost/shared";
import { InvalidInput } from "#server/shared/errors.js";
import { PROJECT_NAME_MAX, type Project, type ProjectSummary } from "./domain.js";

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function parseName(input: unknown, allowed: string[]): Record<string, unknown> & { name: string } {
  if (!isRecord(input) || typeof input.name !== "string") throw new InvalidInput("name must be a string");
  const extra = Object.keys(input).find((k) => !allowed.includes(k));
  if (extra) throw new InvalidInput(`unknown field ${extra}`);
  if (hasForbiddenNameChars(input.name)) throw new InvalidInput("The project name cannot contain line breaks, tabs or control characters.");
  const name = input.name.trim();
  if (!name) throw new InvalidInput("name must not be blank");
  if (name.length > PROJECT_NAME_MAX) throw new InvalidInput(`name must be at most ${PROJECT_NAME_MAX} characters`);
  return { ...input, name };
}

export function parseNameBody(input: unknown): { name: string } {
  return { name: parseName(input, ["name"]).name };
}

export function parseCreateBody(input: unknown): { name: string; template?: string } {
  const { name, template } = parseName(input, ["name", "template"]);
  if (template === undefined) return { name };
  if (typeof template !== "string" || !template) throw new InvalidInput("template must be a non-empty string");
  return { name, template };
}

export const toProjectOut = (p: Project): ProjectResponse => ({
  id: p.id,
  name: p.name,
  folder: p.folder,
  createdAt: p.createdAt,
  updatedAt: p.updatedAt,
});

const toSummaryOut = (s: ProjectSummary): ProjectSummaryResponse => ({
  ...toProjectOut(s.project),
  editedAt: s.editedAt,
  blocks: s.blocks,
  connections: s.connections,
  cloud: { ...s.cloud, gcp: s.cloud.gcp && { project: s.cloud.gcp.project, region: s.cloud.gcp.region } },
  lastRun: s.lastRun ? { ...s.lastRun } : null,
  repo: s.repo ? { ...s.repo } : null,
  sync: { state: s.sync.state, checking: s.sync.checking, checkedAt: s.sync.checkedAt, clouds: s.sync.clouds },
  stack: s.stack,
});

export const toListOut = (root: string, summaries: ProjectSummary[]): ProjectListResponse => ({
  root,
  projects: summaries.map(toSummaryOut),
});
