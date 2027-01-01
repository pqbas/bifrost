import type { GcpTarget } from "@bifrost/shared";

export interface GoogleKind {
  type: string;
  items: string;
  url: (place: GcpTarget) => string;
  children?: Omit<GoogleKind, "url" | "children"> & { url: (parent: string) => string };
}

const inUrl = encodeURIComponent;

const inRegion =
  (base: string, collection: string): GoogleKind["url"] =>
  ({ project, region }) =>
    `${base}/projects/${inUrl(project)}/locations/${inUrl(region)}/${collection}`;

const inProject =
  (base: string, collection: string): GoogleKind["url"] =>
  ({ project }) =>
    `${base}/projects/${inUrl(project)}/${collection}`;

const API_GATEWAY = "https://apigateway.googleapis.com/v1";
const PUBSUB = "https://pubsub.googleapis.com/v1";
const COMPUTE = "https://compute.googleapis.com/compute/v1";

export const GOOGLE_KINDS: readonly GoogleKind[] = [
  { type: "google_cloud_run_v2_service", items: "services", url: inRegion("https://run.googleapis.com/v2", "services") },
  { type: "google_cloudfunctions2_function", items: "functions", url: inRegion("https://cloudfunctions.googleapis.com/v2", "functions") },
  { type: "google_artifact_registry_repository", items: "repositories", url: inRegion("https://artifactregistry.googleapis.com/v1", "repositories") },
  { type: "google_storage_bucket", items: "items", url: ({ project }) => `https://storage.googleapis.com/storage/v1/b?project=${inUrl(project)}` },
  { type: "google_pubsub_topic", items: "topics", url: inProject(PUBSUB, "topics") },
  { type: "google_pubsub_subscription", items: "subscriptions", url: inProject(PUBSUB, "subscriptions") },
  { type: "google_secret_manager_secret", items: "secrets", url: inProject("https://secretmanager.googleapis.com/v1", "secrets") },
  { type: "google_redis_instance", items: "instances", url: inRegion("https://redis.googleapis.com/v1", "instances") },
  { type: "google_eventarc_trigger", items: "triggers", url: inRegion("https://eventarc.googleapis.com/v1", "triggers") },
  { type: "google_workflows_workflow", items: "workflows", url: inRegion("https://workflows.googleapis.com/v1", "workflows") },
  {
    type: "google_api_gateway_api",
    items: "apis",
    url: inProject(API_GATEWAY, "locations/global/apis"),
    children: { type: "google_api_gateway_api_config", items: "apiConfigs", url: (api) => `${API_GATEWAY}/${api}/configs` },
  },
  { type: "google_api_gateway_gateway", items: "gateways", url: inProject(API_GATEWAY, "locations/-/gateways") },
  { type: "google_compute_global_address", items: "items", url: inProject(COMPUTE, "global/addresses") },
  { type: "google_compute_global_forwarding_rule", items: "items", url: inProject(COMPUTE, "global/forwardingRules") },
];

export const withoutProject = (id: string): string => id.replace(/^(?:https?:\/\/[^/]+\/(?:compute\/)?(?:v1\/)?)?projects\/[^/]+\//, "");
