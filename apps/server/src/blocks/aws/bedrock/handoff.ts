import { settings } from "../../../features/terraform/domain/topology.js";
import { title } from "../../../features/handoff/domain/context.js";
import type { HandoffBehavior } from "../../model.js";

export const bedrockHandoff: HandoffBehavior = {
  env: {
    MODEL_ID: (to) => ({ meaning: `Model id of ${title(to)}, for InvokeModel or Converse`, example: settings.bedrock(to).modelId }),
  },
  sdk: {
    node: (env) => [
      'import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";',
      `await new BedrockRuntimeClient({}).send(new ConverseCommand({ modelId: ${env("MODEL_ID")}, messages: [{ role: "user", content: [{ text: "Hello" }] }] }));`,
    ],
    python: (env) => [
      "import boto3",
      `boto3.client("bedrock-runtime").converse(modelId=${env("MODEL_ID")}, messages=[{"role": "user", "content": [{"text": "Hello"}]}])`,
    ],
  },
};
