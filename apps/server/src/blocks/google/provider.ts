import { SUGGESTED_GCP_REGION } from "@bifrost/shared";
import { attr, block, bool, hashicorpProvider, obj, raw, str, variable, type Item, type Value } from "#server/features/terraform/domain/hcl.js";
import { usesGoogleBuild } from "#server/features/terraform/domain/google/build.js";
import { googleChunks } from "#server/features/terraform/domain/google/files.js";
import { GCP_PROJECT, GCP_REGION } from "#server/features/terraform/domain/google/names.js";
import { isGoogleBetaType } from "#server/features/terraform/domain/google/resources.js";
import type { ProviderDeclaration, TerraformProvider } from "../model.js";
import { usesNeed } from "../registry.js";

const VERSION = "~> 8.0";

export const GOOGLE_PROJECT_ID_LABEL = "bifrost-project-id";

const target = (projectId?: string): Item[] => [
  attr("project", GCP_PROJECT),
  attr("region", GCP_REGION),
  attr("user_project_override", bool(true)),
  attr("billing_project", GCP_PROJECT),
  attr("default_labels", obj([["managed-by", str("bifrost")], ["project", raw("var.project")], ...(projectId ? [[GOOGLE_PROJECT_ID_LABEL, str(projectId)] satisfies [string, Value]] : [])])),
];

/** Has the resources that hashicorp/google leaves out. Always declared next to it, which already brings the variables. */
const googleBetaProvider: ProviderDeclaration = {
  requiredProvider: hashicorpProvider("google-beta", VERSION),
  providerBlock: (projectId) => block("provider", ["google-beta"], target(projectId)),
};

export const googleTerraformProvider: TerraformProvider = {
  requiredProvider: hashicorpProvider("google", VERSION),
  providerBlock: (projectId) => block("provider", ["google"], target(projectId)),
  variables: [
    block("variable", ["gcp_project"], [attr("description", str("Google Cloud project id to deploy to.")), attr("type", raw("string"))]),
    variable("gcp_region", "string", "Google Cloud region to deploy to.", attr("default", str(SUGGESTED_GCP_REGION))),
  ],
  extraProviders: (nodes, trackedTypes) => (usesNeed(nodes, "googleBeta") || trackedTypes.some(isGoogleBetaType) ? [googleBetaProvider] : []),
  helperProviders: (nodes) => (usesGoogleBuild(nodes) ? [hashicorpProvider("time", "~> 0.12")] : []),
  files: (t, nodes) => {
    const { apis, build, iam } = googleChunks(t, nodes);
    return [
      { name: "apis.tf", chunks: apis, placement: "beforeMain" },
      { name: "build.tf", chunks: build, placement: "beforeMain" },
      { name: "iam.tf", chunks: iam, placement: "afterWiring" },
    ];
  },
  projectLength: { min: 0, max: 62 },
  wireSeparator: "__to__",
  namePrefix: (project) => project,
  accessResources: () => [],
  granteeText: () => "for its service account",
};
