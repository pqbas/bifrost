import type { AWS_BLOCKS } from "@bifrost/shared";
import apiGateway from "./Arch_Amazon-API-Gateway_64.svg";
import lambda from "./Arch_AWS-Lambda_64.svg";
import sqs from "./Arch_Amazon-Simple-Queue-Service_64.svg";
import dynamodb from "./Arch_Amazon-DynamoDB_64.svg";
import alb from "./Arch_Elastic-Load-Balancing_64.svg";
import ec2 from "./Arch_Amazon-EC2_64.svg";
import fargate from "./Arch_AWS-Fargate_64.svg";
import rds from "./Arch_Amazon-RDS_64.svg";
import redis from "./Arch_Amazon-ElastiCache_64.svg";
import s3 from "./Arch_Amazon-Simple-Storage-Service_64.svg";
import sns from "./Arch_Amazon-Simple-Notification-Service_64.svg";
import eventbridge from "./Arch_Amazon-EventBridge_64.svg";
import stepFunctions from "./Arch_AWS-Step-Functions_64.svg";
import textract from "./Arch_Amazon-Textract_64.svg";
import bedrock from "./Arch_Amazon-Bedrock_64.svg";

/** Official icons, unmodified. */
export const AWS_ICONS: Readonly<Record<keyof typeof AWS_BLOCKS, string>> = {
  apiGateway,
  lambda,
  sqs,
  dynamodb,
  alb,
  ec2,
  fargate,
  rds,
  redis,
  s3,
  sns,
  eventbridge,
  stepFunctions,
  textract,
  bedrock,
};
