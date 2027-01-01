import type { AdoptableType, CloudProvider } from "@bifrost/shared";
import type { JsonRecord } from "#server/features/deploy/check/domain/json.js";
import type { CloudPlaces } from "#server/features/deploy/check/domain/model.js";

export interface NamedResource {
  type: AdoptableType;
  name: string;
}

export interface OwnershipQuery<C extends CloudProvider> extends NamedResource {
  projectId: string;
  address: string;
  place: CloudPlaces[C];
}

export interface OwnershipReader<C extends CloudProvider = CloudProvider> {
  readTags(query: OwnershipQuery<C>, signal: AbortSignal): Promise<JsonRecord | null>;
  stateId(resource: NamedResource, place: CloudPlaces[C]): string;
}

export type OwnershipReaders = { readonly [C in CloudProvider]: OwnershipReader<C> };
