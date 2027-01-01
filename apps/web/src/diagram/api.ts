import { API, DIAGRAM_BASE_REVISION_HEADER, DIAGRAM_WRITER_HEADER, parseDiagram, type Diagram, type PutDiagramResponse, type TerraformResponse } from "@bifrost/shared";
import type { SaveOutcome } from "./sync";
import { apiFetch } from "../http";

const diagramPath = (projectId: string): string => API.diagram(encodeURIComponent(projectId));
const terraformPath = (projectId: string): string => API.terraform(encodeURIComponent(projectId));

export async function fetchDiagram(projectId: string): Promise<Diagram> {
  const res = await apiFetch(diagramPath(projectId));
  if (!res.ok) throw new Error(`GET ${diagramPath(projectId)} failed: ${res.status}`);
  const parsed = parseDiagram(await res.json());
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.diagram;
}

export const diagramEventsUrl = (projectId: string): string => API.diagramEvents(encodeURIComponent(projectId));

export async function saveDiagram(projectId: string, diagram: Diagram, baseRevision: string | null, writer: string): Promise<SaveOutcome> {
  const headers: Record<string, string> = { "content-type": "application/json", [DIAGRAM_WRITER_HEADER]: writer };
  if (baseRevision) headers[DIAGRAM_BASE_REVISION_HEADER] = baseRevision;
  const res = await apiFetch(diagramPath(projectId), { method: "PUT", headers, body: JSON.stringify(diagram) });
  if (res.status === 409) return { status: "conflict" };
  if (!res.ok) throw new Error(`PUT ${diagramPath(projectId)} failed: ${res.status}`);
  return { status: "saved", updatedAt: ((await res.json()) as PutDiagramResponse).updatedAt };
}

export async function fetchTerraform(projectId: string, diagram: Diagram, signal?: AbortSignal): Promise<TerraformResponse> {
  const res = await apiFetch(terraformPath(projectId), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(diagram),
    ...(signal ? { signal } : {}),
  });
  if (!res.ok) throw new Error(`POST ${terraformPath(projectId)} failed: ${res.status}`);
  return (await res.json()) as TerraformResponse;
}
