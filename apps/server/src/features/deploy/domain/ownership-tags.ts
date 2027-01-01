import type { CloudProvider } from "@bifrost/shared";
import { AWS_PROJECT_ID_TAG } from "../../../blocks/aws/provider.js";
import { GOOGLE_PROJECT_ID_LABEL } from "../../../blocks/google/provider.js";

export interface OwnershipKeys {
  managed: string;
  slug: string;
  id: string;
}

export const MANAGED_BY_BIFROST = "bifrost";

export const OWNERSHIP_TAGS: Readonly<Record<CloudProvider, OwnershipKeys>> = {
  aws: { managed: "ManagedBy", slug: "Project", id: AWS_PROJECT_ID_TAG },
  gcp: { managed: "managed-by", slug: "project", id: GOOGLE_PROJECT_ID_LABEL },
};
