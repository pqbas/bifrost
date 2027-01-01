import { cloudOfResourceType } from "../../clouds.js";

const TYPE_UNCHANGED_BY_DESTROY = "google_project_service";

export const locksGcpTarget = (resources: readonly { type: string }[]): boolean =>
  resources.some(({ type }) => type !== TYPE_UNCHANGED_BY_DESTROY && cloudOfResourceType(type) === "gcp");
