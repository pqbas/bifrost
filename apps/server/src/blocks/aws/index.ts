import type { BlockKind } from "@bifrost/shared";
import type { ServerBlock } from "../model.js";
import { albServer } from "./alb/index.js";
import { apiGatewayServer } from "./api-gateway/index.js";
import { bedrockServer } from "./bedrock/index.js";
import { dynamodbServer } from "./dynamodb/index.js";
import { ec2Server } from "./ec2/index.js";
import { eventbridgeServer } from "./eventbridge/index.js";
import { fargateServer } from "./fargate/index.js";
import { lambdaServer } from "./lambda/index.js";
import { rdsServer } from "./rds/index.js";
import { redisServer } from "./redis/index.js";
import { s3Server } from "./s3/index.js";
import { snsServer } from "./sns/index.js";
import { sqsServer } from "./sqs/index.js";
import { stepFunctionsServer } from "./step-functions/index.js";
import { textractServer } from "./textract/index.js";

export const AWS_SERVER_BLOCKS = {
  apiGateway: apiGatewayServer,
  alb: albServer,
  lambda: lambdaServer,
  ec2: ec2Server,
  fargate: fargateServer,
  dynamodb: dynamodbServer,
  rds: rdsServer,
  redis: redisServer,
  s3: s3Server,
  sqs: sqsServer,
  sns: snsServer,
  eventbridge: eventbridgeServer,
  stepFunctions: stepFunctionsServer,
  textract: textractServer,
  bedrock: bedrockServer,
} satisfies Record<BlockKind, ServerBlock>;
