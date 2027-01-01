export { GCP_REGION_PATTERN } from "../../blocks/google/names.js";

export const GCP_REGIONS = [
  "us-central1",
  "us-east1",
  "us-east4",
  "us-west1",
  "us-west2",
  "northamerica-northeast1",
  "southamerica-east1",
  "southamerica-west1",
  "europe-west1",
  "europe-west2",
  "europe-west3",
  "europe-west4",
  "europe-southwest1",
  "asia-south1",
  "asia-northeast1",
  "asia-southeast1",
  "australia-southeast1",
] as const;

/** Suggested in the app and used as the Terraform default. Never saved on its own. */
export const SUGGESTED_GCP_REGION = "us-central1";
export const GCP_PROJECT_PATTERN = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;

export interface GcpTarget {
  project: string;
  region: string;
}

/** A Google Cloud target with the email of the account that reaches it. */
export interface GcpIdentity extends GcpTarget {
  account: string;
}

export interface GcpProject {
  id: string;
  name: string;
}

export interface GcpProjectsResponse {
  account: string;
  projects: GcpProject[];
}
