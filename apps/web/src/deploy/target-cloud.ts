import { cloudsOfResources, locksGcpTarget, type CloudProvider, type DeployedResource, type DeploySettings, type DeployStartRequest, type DeployStatusResponse } from "@bifrost/shared";
import type { DeploySnapshot, DeployStore, Identities } from "./store";

export interface TargetCloud {
  key(settings: DeploySettings): string;
  place(settings: DeploySettings): readonly string[];
  billedProject?(settings: DeploySettings): string | null;
  loadChoices?(store: DeployStore): void;
  confirm(identities: Identities): Pick<DeployStartRequest, "account" | "gcp"> | null;
  isWrong(state: DeploySnapshot, status: DeployStatusResponse, draft: string | null): boolean;
}

type TargetLock = (resources: readonly DeployedResource[]) => boolean;

/** Clouds whose target stays free while some resource kinds remain; the rest lock with any resource in them. */
const targetLocks: Partial<Record<CloudProvider, TargetLock>> = { gcp: locksGcpTarget };

/** With resources in a cloud, its target is fixed until they are destroyed, unless the cloud has its own lock rule. */
export const isLocked = (status: DeployStatusResponse, cloud: CloudProvider): boolean => {
  const resources = status.deployment?.resources ?? [];
  const lock = targetLocks[cloud];
  return lock ? lock(resources) : cloudsOfResources(resources).includes(cloud);
};
