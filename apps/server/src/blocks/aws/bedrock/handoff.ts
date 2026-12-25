import { settings } from "../../../features/terraform/domain/topology.js";
import { title } from "../../../features/handoff/domain/context.js";
import type { HandoffBehavior } from "../../model.js";

export const bedrockHandoff: HandoffBehavior = {
  env: {
    MODEL_ID: (to) => ({ meaning: `Id del modelo de ${title(to)}, para InvokeModel o Converse`, example: settings.bedrock(to).modelId }),
  },
  sdk: {
    node: (env) => [
      'import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";',
      `await new BedrockRuntimeClient({}).send(new ConverseCommand({ modelId: ${env("MODEL_ID")}, messages: [{ role: "user", content: [{ text: "Hola" }] }] }));`,
    ],
    python: (env) => [
      "import boto3",
      `boto3.client("bedrock-runtime").converse(modelId=${env("MODEL_ID")}, messages=[{"role": "user", "content": [{"text": "Hola"}]}])`,
    ],
  },
};
