import { join } from "node:path";
import type { GcpTarget } from "@bifrost/shared";

export const GOOGLE_STRIPPED_ENV: readonly string[] = [
  "GOOGLE_APPLICATION_CREDENTIALS",
  "GOOGLE_CREDENTIALS",
  "GOOGLE_OAUTH_ACCESS_TOKEN",
  "GOOGLE_IMPERSONATE_SERVICE_ACCOUNT",
  "GOOGLE_PROJECT",
  "GOOGLE_CLOUD_PROJECT",
  "GCLOUD_PROJECT",
  "GOOGLE_REGION",
  "GOOGLE_ZONE",
  "TF_VAR_gcp_project",
  "TF_VAR_gcp_region",
];
export const GOOGLE_STRIPPED_PREFIX = /^CLOUDSDK_(AUTH|CORE)_/;

/** Terraform ignores CLOUDSDK_CONFIG, so it is pointed at the login that `gcloud` leaves in that folder. */
const googleLogin = (base: Record<string, string | undefined>): Record<string, string> =>
  base.CLOUDSDK_CONFIG ? { GOOGLE_APPLICATION_CREDENTIALS: join(base.CLOUDSDK_CONFIG, "application_default_credentials.json") } : {};

export const googleTerraformVariables = (base: Record<string, string | undefined>, gcp: GcpTarget): Record<string, string> => ({
  ...googleLogin(base),
  TF_VAR_gcp_project: gcp.project,
  TF_VAR_gcp_region: gcp.region,
});
