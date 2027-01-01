import { attr, block, list, raw, type Item, type Value } from "../hcl.js";
import { ref, type Addressable } from "../topology.js";

/** APIs each resource type calls, so it waits until they are on. */
const API_OF_TYPE: ReadonlyArray<readonly [prefix: string, apis: readonly string[]]> = [
  ["google_service_account", ["iam"]],
  ["google_project_iam_member", ["cloudresourcemanager"]],
  ["google_cloud_run_v2_service", ["run"]],
  ["google_cloudfunctions2_function", ["cloudfunctions", "run", "cloudbuild", "artifactregistry"]],
  ["google_artifact_registry", ["artifactregistry"]],
  ["google_storage", ["storage"]],
  ["google_api_gateway", ["apigateway", "servicemanagement", "servicecontrol"]],
  ["google_compute", ["compute"]],
  ["google_firestore", ["firestore"]],
  ["google_sql", ["sqladmin"]],
  ["google_secret_manager", ["secretmanager"]],
  ["google_redis", ["redis", "compute"]],
  ["google_pubsub", ["pubsub"]],
  ["google_eventarc", ["eventarc", "pubsub"]],
  ["google_cloud_scheduler", ["cloudscheduler"]],
  ["google_workflows", ["workflows", "workflowexecutions"]],
];

export const apiAddress = (api: string): string => `google_project_service.${api}`;

export const waitFor = (addresses: readonly string[]): Item[] => (addresses.length ? [attr("depends_on", list([...new Set(addresses)].map(raw)))] : []);

const apisOfType = (type: string): readonly string[] => API_OF_TYPE.find(([prefix]) => type.startsWith(prefix))?.[1] ?? [];

/** A Google resource that waits for its APIs and for `after`. */
export const googleResource = (type: string, name: string, body: Item[], after: readonly string[] = []): Item =>
  block("resource", [type, name], [...body, ...waitFor([...apisOfType(type).map(apiAddress), ...after])]);

/** A resource type that only exists in hashicorp/google-beta. Its block must declare the `googleBeta` need. */
export const googleBetaResource = (type: string, name: string, body: Item[]): Item => googleResource(type, name, [attr("provider", raw("google-beta")), ...body]);

/** Tells whether a resource that is already deployed can only be managed with hashicorp/google-beta. */
export const isGoogleBetaType = (type: string): boolean => type.startsWith("google_api_gateway_");

export const googleData = (type: string, name: string, body: Item[] = []): Item => block("data", [type, name], [...body, ...waitFor(apisOfType(type).map(apiAddress))]);

export const accountEmail = (n: Addressable): Value => ref("google_service_account", n, "email");
export const accountMember = (n: Addressable): Value => ref("google_service_account", n, "member");

export const secretResource = (name: string, secretId: string): Item =>
  googleResource("google_secret_manager_secret", name, [attr("secret_id", { k: "str", v: secretId }), block("replication", [], [block("auto", [], [])])]);

/** Full name, projects/…/secrets/…. */
export const secretFullName = (name: string): Value => raw(`google_secret_manager_secret.${name}.id`);
