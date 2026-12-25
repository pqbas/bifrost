import {
  DEPLOY_API,
  type AwsIdentity,
  type DeployKind,
  type DeployProfilesResponse,
  type DeployRun,
  type DeployRunLogResponse,
  type DeployRunsResponse,
  type DeployStartRequest,
  type DeploySettings,
  type DeployStatusResponse,
  type ErrorResponse,
} from "@bifrost/shared";
import { apiFetch } from "../http";

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await apiFetch(path, init);
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ErrorResponse | null;
    throw new Error(body?.error ?? `${init.method ?? "GET"} ${path} falló con ${res.status}`);
  }
  return (await res.json()) as T;
}

const enc = encodeURIComponent;

export const fetchDeployStatus = (projectId: string): Promise<DeployStatusResponse> => request(DEPLOY_API.status(enc(projectId)));

export const fetchProfiles = (projectId: string): Promise<DeployProfilesResponse> => request(DEPLOY_API.profiles(enc(projectId)));

export const fetchIdentity = (projectId: string): Promise<AwsIdentity> => request(DEPLOY_API.identity(enc(projectId)));

export const saveSettings = (projectId: string, settings: DeploySettings): Promise<DeployStatusResponse> =>
  request(DEPLOY_API.settings(enc(projectId)), { method: "PUT", body: JSON.stringify(settings) });

export const startRun = (projectId: string, kind: DeployKind, account: string, confirm?: string): Promise<DeployRun> =>
  request(DEPLOY_API.start(enc(projectId)), { method: "POST", body: JSON.stringify({ kind, account, ...(confirm ? { confirm } : {}) } satisfies DeployStartRequest) });

export const approveRun = (projectId: string, runId: string): Promise<DeployRun> =>
  request(DEPLOY_API.approve(enc(projectId), enc(runId)), { method: "POST", body: "{}" });

export const fetchRuns = (projectId: string): Promise<DeployRunsResponse> => request(DEPLOY_API.runs(enc(projectId)));

export const fetchRunLog = (projectId: string, runId: string): Promise<DeployRunLogResponse> => request(DEPLOY_API.runLog(enc(projectId), enc(runId)));

export const cancelRun = (projectId: string, runId: string): Promise<DeployRun> =>
  request(DEPLOY_API.cancel(enc(projectId), enc(runId)), { method: "POST", body: "{}" });

export const discardRun = (projectId: string, runId: string): Promise<DeployRun> =>
  request(DEPLOY_API.discard(enc(projectId), enc(runId)), { method: "POST", body: "{}" });

export const deployEventsUrl = (projectId: string): string => DEPLOY_API.events(enc(projectId));
