import type { AwsTarget, CheckedResource, CloudCheckError, CloudProvider, GcpIdentity, GcpTarget } from "@bifrost/shared";

export interface StateResource {
  address: string;
  type: string;
  ids: string[];
}

export interface TrackedResource extends StateResource {
  nodeIds: string[];
}

export type SavedTracked = Omit<TrackedResource, "ids">;

export interface DeclaredResource {
  address: string;
  type: string;
  nodeIds: string[];
  sets: string[];
}

export interface AwsPlaceRecord {
  account: string;
  region: string;
}

export interface CloudRecord {
  clouds: { aws?: AwsPlaceRecord; gcp?: GcpIdentity };
  declared: DeclaredResource[];
}

export interface CloudPlaces {
  aws: AwsTarget & { account: string };
  gcp: GcpTarget;
}

export interface FoundIssue extends CheckedResource {
  nodeIds: string[];
}

export interface SavedCloudCheck {
  checkedAt: string | null;
  attemptedAt: string;
  error: CloudCheckError | null;
  tracked: SavedTracked[];
  issues: FoundIssue[];
}

export interface SavedCheck {
  checkedAt: string | null;
  clouds: Partial<Record<CloudProvider, SavedCloudCheck>>;
}

export interface FoundOrphan {
  type: string;
  name: string;
  id: string;
}

export interface CloudFindings {
  missing: string[];
  differs: string[];
  orphans: FoundOrphan[];
}

export interface ExpectedResource {
  address: string;
  type: string;
  name: string;
  prefix: boolean;
}

export interface OwnedExpected extends ExpectedResource {
  nodeIds: string[];
}
