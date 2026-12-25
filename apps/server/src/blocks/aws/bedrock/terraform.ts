import { bedrockModelParts } from "@bifrost/shared";
import { comment, lit, str, type Item, type Value } from "../../../features/terraform/domain/hcl.js";
import { grantedBy, unusedAccessTarget } from "../../../features/terraform/domain/compute.js";
import { statement } from "../../../features/terraform/domain/iam.js";
import { settings } from "../../../features/terraform/domain/topology.js";
import type { TerraformBehavior } from "../../model.js";

function bedrockResources(modelId: string): Value[] {
  const { profile, foundationModel } = bedrockModelParts(modelId);
  if (!profile) return [str(`arn:aws:bedrock:\${var.aws_region}::foundation-model/${modelId}`)];
  return [str(`arn:aws:bedrock:\${var.aws_region}:*:inference-profile/${modelId}`), str(`arn:aws:bedrock:*::foundation-model/${foundationModel}`)];
}

export const bedrockTerraform: TerraformBehavior = {
  resources: (t, n): Item[] => [
    comment(`Bedrock model ${settings.bedrock(n).modelId} has no resources. Invoke permissions go in the roles of: ${grantedBy(t, n)}.`),
    comment("Make sure the model is enabled for this account and region in the Bedrock console."),
  ],
  warnings: unusedAccessTarget,
  outputs: () => [],
  grant: (to) => {
    const { modelId } = settings.bedrock(to);
    return {
      statements: [statement(`InvokeModel${to.statementId}`, ["bedrock:InvokeModel", "bedrock:InvokeModelWithResponseStream"], bedrockResources(modelId))],
      env: [[`${to.envPrefix}_MODEL_ID`, lit(modelId)]],
      summary: `bedrock:InvokeModel on ${modelId} + model id env var`,
    };
  },
};
