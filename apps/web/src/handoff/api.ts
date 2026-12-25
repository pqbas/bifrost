import { API, type HandoffResponse, type OpenFolderResponse } from "@bifrost/shared";
import { apiFetch, downloadApiFile } from "../http";

const id = (projectId: string): string => encodeURIComponent(projectId);

export async function fetchHandoff(projectId: string): Promise<HandoffResponse> {
  const res = await apiFetch(API.handoff(id(projectId)));
  if (!res.ok) throw new Error(`GET ${API.handoff(id(projectId))} failed: ${res.status}`);
  return (await res.json()) as HandoffResponse;
}

export async function openHandoffFolder(projectId: string, nodeId: string): Promise<OpenFolderResponse> {
  const path = API.handoffOpen(id(projectId), encodeURIComponent(nodeId));
  const res = await apiFetch(path, { method: "POST" });
  if (!res.ok) throw new Error(`POST ${path} failed: ${res.status}`);
  return (await res.json()) as OpenFolderResponse;
}

export const downloadHandoff = (projectId: string): Promise<void> => downloadApiFile(API.handoffZip(id(projectId)));
