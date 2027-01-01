import { albBlock } from "./alb.js";
import { apiGatewayBlock } from "./api-gateway.js";
import { bedrockBlock } from "./bedrock.js";
import { dynamodbBlock } from "./dynamodb.js";
import { ec2Block } from "./ec2.js";
import { eventbridgeBlock } from "./eventbridge.js";
import { fargateBlock } from "./fargate.js";
import { lambdaBlock } from "./lambda.js";
import { rdsBlock } from "./rds.js";
import { redisBlock } from "./redis.js";
import { s3Block } from "./s3.js";
import { snsBlock } from "./sns.js";
import { sqsBlock } from "./sqs.js";
import { stepFunctionsBlock } from "./step-functions.js";
import { textractBlock } from "./textract.js";

export const AWS_BLOCKS = {
  apiGateway: apiGatewayBlock,
  alb: albBlock,
  lambda: lambdaBlock,
  ec2: ec2Block,
  fargate: fargateBlock,
  dynamodb: dynamodbBlock,
  rds: rdsBlock,
  redis: redisBlock,
  s3: s3Block,
  sqs: sqsBlock,
  sns: snsBlock,
  eventbridge: eventbridgeBlock,
  stepFunctions: stepFunctionsBlock,
  textract: textractBlock,
  bedrock: bedrockBlock,
} as const;

export type AwsKind = keyof typeof AWS_BLOCKS;

export * from "./alb.js";
export * from "./api-gateway.js";
export * from "./bedrock.js";
export * from "./dynamodb.js";
export * from "./ec2.js";
export * from "./eventbridge.js";
export * from "./fargate.js";
export * from "./lambda.js";
export * from "./rds.js";
export * from "./redis.js";
export * from "./s3.js";
export * from "./sns.js";
export * from "./sqs.js";
export * from "./step-functions.js";
export * from "./textract.js";
