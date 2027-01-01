import { bedrockModelParts } from "@bifrost/shared";
import { comment, lit, str, type Item, type Value } from "#server/features/terraform/domain/hcl.js";
import { grantedBy, unusedAccessTarget } from "#server/features/terraform/domain/aws/compute.js";
import { statement, statementIdOf } from "#server/features/terraform/domain/aws/iam.js";
import { settings } from "#server/features/terraform/domain/topology.js";
import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { AwsBlockTerraform, type AwsAccessGrant } from "../contract.js";
import type { Output } from "#server/blocks/contract/terraform.js";

class BedrockTerraform extends AwsBlockTerraform {
  resources(t: Topology, n: NamedNode): Item[] {
    return [
      comment(`Bedrock model ${settings.bedrock(n).modelId} has no resources. Invoke permissions go in the roles of: ${grantedBy(t, n)}.`),
      comment("Make sure the model is enabled for this account and region in the Bedrock console."),
    ];
  }

  outputs(): Output[] {
    return [];
  }

  override warnings(t: Topology, n: NamedNode): string[] {
    return unusedAccessTarget(t, n);
  }

  override grant(to: NamedNode): AwsAccessGrant {
    const { modelId } = settings.bedrock(to);
    return {
      statements: [statement(`InvokeModel${statementIdOf(to)}`, ["bedrock:InvokeModel", "bedrock:InvokeModelWithResponseStream"], this.bedrockResources(modelId))],
      env: [[`${to.envPrefix}_MODEL_ID`, lit(modelId)]],
      summary: `bedrock:InvokeModel on ${modelId} + model id env var`,
    };
  }

  private bedrockResources(modelId: string): Value[] {
    const { profile, foundationModel } = bedrockModelParts(modelId);
    if (!profile) return [str(`arn:aws:bedrock:\${var.aws_region}::foundation-model/${modelId}`)];
    return [str(`arn:aws:bedrock:\${var.aws_region}:*:inference-profile/${modelId}`), str(`arn:aws:bedrock:*::foundation-model/${foundationModel}`)];
  }
}

export const bedrockTerraform = new BedrockTerraform();
