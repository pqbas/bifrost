import { accessGrant } from "#server/features/terraform/domain/access.js";
import { defaultNetworkItems, ingressFromGroup, usesDefaultNetwork } from "#server/features/terraform/domain/aws/network.js";
import { attr, block, comment, hashicorpProvider, obj, raw, str, variable, type Value } from "#server/features/terraform/domain/hcl.js";
import type { Chunk } from "#server/features/terraform/domain/model.js";
import type { TerraformProvider } from "../model.js";
import { usesNeed } from "../registry.js";
import { awsSide } from "./side.js";

export const AWS_PROJECT_ID_TAG = "BifrostProjectId";

const networkChunk = (): Chunk => ({
  items: [comment("Default VPC of the account, limited to subnets whose zones offer current instance types."), ...defaultNetworkItems()],
  nodeIds: [],
  edgeIds: [],
});

export const awsTerraformProvider: TerraformProvider = {
  requiredProvider: hashicorpProvider("aws", "~> 6.0"),
  providerBlock: (projectId) =>
    block("provider", ["aws"], [
      attr("region", raw("var.aws_region")),
      block("default_tags", [], [
        attr("tags", obj([["Project", raw("var.project")], ["ManagedBy", str("bifrost")], ...(projectId ? [[AWS_PROJECT_ID_TAG, str(projectId)] satisfies [string, Value]] : [])])),
      ]),
    ]),
  variables: [variable("aws_region", "string", "AWS region to deploy to.", attr("default", str("us-east-1")))],
  optionalVariables: (nodes) =>
    usesNeed(nodes, "logRetention") ? [variable("log_retention_days", "number", "Days to keep Lambda and container logs.", attr("default", raw("14")))] : [],
  files: (t, nodes) => [{ name: "network.tf", chunks: usesDefaultNetwork(t, nodes) ? [networkChunk()] : [], placement: "beforeMain" }],
  projectLength: { min: 1, max: 30 },
  wireSeparator: "_to_",
  namePrefix: () => "${var.project}",
  accessResources: (c) => {
    const { port } = accessGrant(c);
    return port === undefined ? [] : [ingressFromGroup(c, c.to, c.from, port, `From ${c.from.kind} ${c.from.tfName}`)];
  },
  granteeText: (from) => `for the ${awsSide(from.kind).terraform.roleNoun} role`,
};
