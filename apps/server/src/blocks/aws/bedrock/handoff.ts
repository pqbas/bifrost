import { settings } from "#server/features/terraform/domain/topology.js";
import { title } from "#server/features/handoff/domain/context.js";
import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import type { DocInput } from "#server/features/handoff/domain/doc-kit.js";
import { AwsBlockHandoff } from "../contract.js";
import type { EnvMeanings, SdkHints } from "#server/blocks/contract/handoff.js";

class BedrockHandoff extends AwsBlockHandoff {
  doc(_input: DocInput): null {
    return null;
  }

  summary(_t: Topology, _n: NamedNode): null {
    return null;
  }

  override env(): EnvMeanings {
    return {
      MODEL_ID: (to) => ({ meaning: `Model id of ${title(to)}, for InvokeModel or Converse`, example: settings.bedrock(to).modelId }),
    };
  }

  override sdk(): SdkHints {
    return {
      node: (env) => [
        'import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";',
        `await new BedrockRuntimeClient({}).send(new ConverseCommand({ modelId: ${env("MODEL_ID")}, messages: [{ role: "user", content: [{ text: "Hello" }] }] }));`,
      ],
      python: (env) => [
        "import boto3",
        `boto3.client("bedrock-runtime").converse(modelId=${env("MODEL_ID")}, messages=[{"role": "user", "content": [{"text": "Hello"}]}])`,
      ],
    };
  }
}

export const bedrockHandoff = new BedrockHandoff();
