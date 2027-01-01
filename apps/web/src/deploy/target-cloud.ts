import { cloudsOfResources, type CloudProvider, type DeploySettings, type DeployStartRequest, type DeployStatusResponse } from "@bifrost/shared";
import type { DeploySnapshot, DeployStore, Identities } from "./store";

export interface TargetCloud {
  key(settings: DeploySettings): string;
  place(settings: DeploySettings): readonly string[];
  billedProject?(settings: DeploySettings): string | null;
  loadChoices?(store: DeployStore): void;
  confirm(identities: Identities): Pick<DeployStartRequest, "account" | "gcp"> | null;
  isWrong(state: DeploySnapshot, status: DeployStatusResponse, draft: string | null): boolean;
}

/** With resources in a cloud, its target is fixed until they are destroyed. */
export const isLocked = (status: DeployStatusResponse, cloud: CloudProvider): boolean => cloudsOfResources(status.deployment?.resources ?? []).includes(cloud);
