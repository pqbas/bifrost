import { CODE_DIR } from "@bifrost/shared";
import { hasNeed } from "../../../../blocks/registry.js";
import { codeFolder, codePathValue, zipExcludes } from "../code.js";
import { attr, block, bool, call, comment, list, obj, raw, str, type Item, type Value } from "../hcl.js";
import type { Chunk, NamedNode, Topology } from "../model.js";
import { bindingResource } from "./iam.js";
import type { GoogleRole } from "./model.js";
import { buildAccountId, buildBucketName, buildRepositoryId, GCP_PROJECT, GCP_REGION, SHARED } from "./names.js";
import { accountMember, googleResource, waitFor } from "./resources.js";

const BUCKET = `google_storage_bucket.${SHARED}`;
const REPOSITORY = `google_artifact_registry_repository.${SHARED}`;
const ACCOUNT = `google_service_account.${SHARED}`;

/** Resources that start a build wait for this, so the roles of the build account have reached Google. */
export const BUILD_READY = `time_sleep.${SHARED}`;
export const BUILD_APIS = ["cloudbuild", "artifactregistry", "storage"] as const;
export const buildAccount: Value = raw(`${ACCOUNT}.id`);
export const buildRepository: Value = raw(`${REPOSITORY}.id`);
export const buildBucket: Value = raw(`${BUCKET}.name`);

const ROLE_PROPAGATION = "60s";

const builtFromFolder = (n: NamedNode): boolean => hasNeed(n, "googleBuild");

/** Zip of the code folder, uploaded with its hash in the name so a new version is a new object. */
export function sourceArchive(t: Topology, n: NamedNode): Item[] {
  return [
    comment(`Code from ${CODE_DIR}/${codeFolder(t, n).slug}/ in the project folder, scaffolded once by Bifrost and never overwritten.`),
    block("data", ["archive_file", n.tfName], [
      attr("type", str("zip")),
      attr("source_dir", codePathValue(t, n)),
      attr("output_path", str(`\${path.module}/build/${n.tfName}.zip`)),
      attr("excludes", zipExcludes()),
      attr("exclude_symlink_directories", bool(true)),
    ]),
    googleResource("google_storage_bucket_object", `${n.tfName}__source`, [
      attr("name", str(`${n.tfName}/\${data.archive_file.${n.tfName}.output_sha256}.zip`)),
      attr("bucket", buildBucket),
      attr("source", raw(`data.archive_file.${n.tfName}.output_path`)),
    ]),
  ];
}

export const sourceObject = (n: NamedNode): Value => raw(`google_storage_bucket_object.${n.tfName}__source.name`);

/** Image built from the folder. Its tag is the hash of the source, so Google builds again only when the code changes. */
export const builtImage = (n: NamedNode): Value => str(`\${${REPOSITORY}.registry_uri}/${n.tfName.replace(/_/g, "-")}:\${substr(data.archive_file.${n.tfName}.output_sha256, 0, 16)}`);

const buildConfig = (image: Value): Value =>
  call(
    "jsonencode",
    obj([
      ["steps", list([obj([["name", str("gcr.io/cloud-builders/docker")], ["args", list([str("build"), str("--tag"), image, str(".")])]])])],
      ["images", list([image])],
      ["serviceAccount", buildAccount],
      ["options", obj([["logging", str("CLOUD_LOGGING_ONLY")]])],
    ]),
  );

/** The token of the login Terraform uses lives only in this shell. `$$` is a Terraform escape. */
const SUBMIT = [
  "set -eu",
  'gcloud_bin="$${BIFROST_GCLOUD_BIN:-gcloud}"',
  'CLOUDSDK_AUTH_ACCESS_TOKEN="$("$gcloud_bin" auth application-default print-access-token)"',
  "export CLOUDSDK_AUTH_ACCESS_TOKEN",
  'printf "%s" "$BUILD_CONFIG" | "$gcloud_bin" builds submit "$BUILD_SOURCE" --quiet --project="$BUILD_PROJECT" --gcs-source-staging-dir="$BUILD_STAGING" --config=/dev/stdin',
].join("\n");

export const imageBuildAddress = (n: NamedNode): string => `terraform_data.${n.tfName}__image`;

export const imageBuild = (n: NamedNode): Item =>
  block("resource", ["terraform_data", `${n.tfName}__image`], [
    attr("triggers_replace", builtImage(n)),
    block("provisioner", ["local-exec"], [
      attr("interpreter", list([str("/bin/sh"), str("-c")])),
      attr("command", str(SUBMIT)),
      attr(
        "environment",
        obj([
          ["BUILD_CONFIG", buildConfig(builtImage(n))],
          ["BUILD_SOURCE", str(`gs://\${${BUCKET}.name}/\${google_storage_bucket_object.${n.tfName}__source.name}`)],
          ["BUILD_STAGING", str(`gs://\${${BUCKET}.name}/staging`)],
          ["BUILD_PROJECT", GCP_PROJECT],
        ]),
      ),
    ]),
    ...waitFor(["google_project_service.cloudbuild", BUILD_READY]),
  ]);

function buildRoles(nodes: readonly NamedNode[]): GoogleRole[] {
  const functions = nodes.some((n) => n.kind === "cloudFunctions");
  return [
    { role: "roles/logging.logWriter", scope: { on: "project" } },
    { role: "roles/artifactregistry.writer", scope: { on: "repository", repository: raw(`${REPOSITORY}.name`) } },
    // Cloud Functions copies the source to a bucket Google creates by itself, so one bucket is not enough for it.
    { role: "roles/storage.objectViewer", scope: functions ? { on: "project" } : { on: "bucket", bucket: buildBucket } },
  ];
}

export function buildChunks(t: Topology, nodes: readonly NamedNode[]): Chunk[] {
  const built = nodes.filter(builtFromFolder);
  if (!built.length) return [];
  const roles = buildRoles(built).map((role) => bindingResource({ name: SHARED, value: accountMember({ tfName: SHARED }) }, SHARED, role));
  return [
    {
      items: [
        comment("Source code and images of the blocks built from their folder. Destroy deletes both with everything in them."),
        googleResource("google_storage_bucket", SHARED, [
          attr("name", buildBucketName(t.project)),
          attr("location", GCP_REGION),
          attr("force_destroy", bool(true)),
          attr("uniform_bucket_level_access", bool(true)),
          attr("public_access_prevention", str("enforced")),
        ]),
        googleResource("google_artifact_registry_repository", SHARED, [
          attr("repository_id", str(buildRepositoryId(t.project))),
          attr("location", GCP_REGION),
          attr("format", str("DOCKER")),
        ]),
      ],
      nodeIds: built.map((n) => n.node.id),
      edgeIds: [],
    },
    {
      items: [
        comment("Account that only builds. No block runs as it."),
        googleResource("google_service_account", SHARED, [attr("account_id", str(buildAccountId(t.project))), attr("display_name", str("Bifrost builds"))]),
        ...roles.map((r) => googleResource(r.type, r.name, r.body)),
        comment("Google takes a while to apply new roles."),
        block("resource", ["time_sleep", SHARED], [
          attr("create_duration", str(ROLE_PROPAGATION)),
          attr("triggers", obj([["roles", str(roles.map((r) => `\${${r.type}.${r.name}.id}`).join(","))]])),
        ]),
      ],
      nodeIds: [],
      edgeIds: [],
    },
  ];
}

export const usesGoogleBuild = (nodes: readonly NamedNode[]): boolean => nodes.some(builtFromFolder);
