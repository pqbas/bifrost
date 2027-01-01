import type { CloudProvider } from "@bifrost/shared";
import { awsDocs } from "./aws/docs.js";
import type { CloudDocs } from "./cloud-docs.js";
import { googleDocs } from "./google/docs.js";

export const CLOUD_DOCS: Readonly<Record<CloudProvider, CloudDocs>> = {
  get aws() {
    return awsDocs;
  },
  get gcp() {
    return googleDocs;
  },
};
