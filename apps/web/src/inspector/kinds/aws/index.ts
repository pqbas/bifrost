import type { AwsInspectors } from "./contract";
import { albInspector } from "./alb";
import { apiGatewayInspector } from "./api-gateway";
import { bedrockInspector } from "./bedrock";
import { dynamodbInspector } from "./dynamodb";
import { ec2Inspector } from "./ec2";
import { eventbridgeInspector } from "./eventbridge";
import { fargateInspector } from "./fargate";
import { lambdaInspector } from "./lambda";
import { rdsInspector } from "./rds";
import { redisInspector } from "./redis";
import { s3Inspector } from "./s3";
import { snsInspector } from "./sns";
import { sqsInspector } from "./sqs";
import { stepFunctionsInspector } from "./step-functions";
import { textractInspector } from "./textract";

export const AWS_INSPECTORS: AwsInspectors = {
  apiGateway: apiGatewayInspector,
  alb: albInspector,
  lambda: lambdaInspector,
  ec2: ec2Inspector,
  fargate: fargateInspector,
  dynamodb: dynamodbInspector,
  rds: rdsInspector,
  redis: redisInspector,
  s3: s3Inspector,
  sqs: sqsInspector,
  sns: snsInspector,
  eventbridge: eventbridgeInspector,
  stepFunctions: stepFunctionsInspector,
  textract: textractInspector,
  bedrock: bedrockInspector,
};
