import type { Deployment } from "@bifrost/shared";
import type { RecordedState } from "../check/domain/ports.js";

export interface RecordedResource {
  address: string;
  type: string;
}

export async function recordedResources(state: RecordedState | undefined, folder: string, deployment: Promise<Deployment | null>): Promise<readonly RecordedResource[]> {
  const [recorded, lastDeployment] = await Promise.all([state?.recorded(folder).catch(() => null), deployment]);
  return recorded ?? lastDeployment?.resources ?? [];
}
