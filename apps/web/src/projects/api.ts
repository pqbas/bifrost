import {
  API,
  DELETE_CONFIRM_PARAM,
  type CreateProjectRequest,
  type ErrorResponse,
  type ProjectListResponse,
  type ProjectResponse,
  type RenameProjectRequest,
  type TemplateListResponse,
  type TemplateResponse,
} from "@bifrost/shared";
import { apiFetch } from "../http";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await apiFetch(path, init);
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ErrorResponse | null;
    throw new ApiError(res.status, body?.error ?? `${init.method ?? "GET"} ${path} failed: ${res.status}`);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export const listProjects = (): Promise<ProjectListResponse> => request(API.projects);

export const getProject = (id: string): Promise<ProjectResponse> => request(API.project(encodeURIComponent(id)));

export const createProject = (name: string, template?: string): Promise<ProjectResponse> =>
  request(API.projects, { method: "POST", body: JSON.stringify((template ? { name, template } : { name }) satisfies CreateProjectRequest) });

export const listTemplates = (): Promise<TemplateResponse[]> =>
  request<TemplateListResponse>(API.templates).then(
    (r) => r.templates,
    () => [],
  );

export const renameProject = (id: string, name: string): Promise<ProjectResponse> =>
  request(API.project(encodeURIComponent(id)), { method: "PATCH", body: JSON.stringify({ name } satisfies RenameProjectRequest) });

export const deleteProject = (id: string, confirmName?: string): Promise<void> =>
  request(`${API.project(encodeURIComponent(id))}${confirmName === undefined ? "" : `?${new URLSearchParams({ [DELETE_CONFIRM_PARAM]: confirmName })}`}`, {
    method: "DELETE",
  });

export function nameErrorText(err: unknown): string {
  if (err instanceof ApiError && err.status === 409) return "Ya existe un proyecto con ese nombre.";
  if (err instanceof ApiError && err.status === 400) return "Revisa el nombre, no puede estar vacío.";
  return "No se pudo guardar. Revisa que el servidor local esté corriendo.";
}
