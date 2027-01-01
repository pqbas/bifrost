import type { CloudProvider, TerraformFile } from "@bifrost/shared";
import type { CloudFindings, CloudPlaces, DeclaredResource, ExpectedResource, StateResource, TrackedResource } from "./model.js";

export interface CheckInput<C extends CloudProvider = CloudProvider> {
  projectId: string;
  projectName: string;
  folder: string;
  place: CloudPlaces[C];
  tracked: readonly TrackedResource[];
  declared: readonly DeclaredResource[];
}

export interface CloudReader<C extends CloudProvider = CloudProvider> {
  check(input: CheckInput<C>, signal: AbortSignal): Promise<CloudFindings>;
  expected(files: readonly TerraformFile[], place: CloudPlaces[C]): ExpectedResource[];
}

export type CloudReaders = { readonly [C in CloudProvider]: CloudReader<C> };

export interface RecordedState {
  recorded(folder: string): Promise<StateResource[] | null>;
}

export interface TrackedState {
  read(folder: string): Promise<StateResource[]>;
}
