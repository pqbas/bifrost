import { CLOUD_PROVIDERS, type DeployStatusResponse } from "@bifrost/shared";
import type { TargetCloud } from "../target-cloud";

/** What was typed is not the saved project yet, so the account on screen isn't the one to confirm. */
export const isUnsavedProject = (draft: string | null, status: DeployStatusResponse): boolean => draft !== null && draft.trim() !== (status.settings.gcp?.project ?? "");

export const googleTarget: TargetCloud = {
  key: ({ gcp }) => (gcp ? `${gcp.project}@${gcp.region}` : "none"),
  place: ({ gcp }) => (gcp ? [gcp.project, gcp.region] : [CLOUD_PROVIDERS.gcp.label]),
  billedProject: ({ gcp }) => gcp?.project ?? null,
  loadChoices: (store) => store.loadGcpProjects(),
  confirm: ({ gcp }) => (gcp.state === "ready" ? { gcp: gcp.identity } : null),
  isWrong: (_state, status, draft) => isUnsavedProject(draft, status),
};
