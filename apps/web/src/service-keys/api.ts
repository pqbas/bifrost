import { SERVICE_KEYS_API, type ErrorResponse, type SaveServiceKeyRequest, type ServiceKeysResponse } from "@bifrost/shared";
import { apiFetch } from "../http";

const id = encodeURIComponent;

async function failure(res: Response, what: string): Promise<Error> {
  const body = (await res.json().catch(() => null)) as ErrorResponse | null;
  return new Error(body?.error ?? `${what} failed: ${res.status}`);
}

export async function fetchServiceKeys(projectId: string): Promise<ServiceKeysResponse> {
  const res = await apiFetch(SERVICE_KEYS_API.list(id(projectId)));
  if (!res.ok) throw await failure(res, "Loading the keys");
  return (await res.json()) as ServiceKeysResponse;
}

export async function saveServiceKey(projectId: string, nodeId: string, key: SaveServiceKeyRequest): Promise<void> {
  const res = await apiFetch(SERVICE_KEYS_API.key(id(projectId), id(nodeId)), { method: "PUT", body: JSON.stringify(key) });
  if (!res.ok) throw await failure(res, "Saving the key");
}

export async function removeServiceKey(projectId: string, nodeId: string): Promise<void> {
  const res = await apiFetch(SERVICE_KEYS_API.key(id(projectId), id(nodeId)), { method: "DELETE" });
  if (!res.ok) throw await failure(res, "Removing the key");
}
