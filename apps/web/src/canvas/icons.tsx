import type { ReactElement } from "react";
import type { BlockKind } from "@bifrost/shared";
import apiGateway from "./aws-icons/Arch_Amazon-API-Gateway_64.svg";
import lambda from "./aws-icons/Arch_AWS-Lambda_64.svg";
import sqs from "./aws-icons/Arch_Amazon-Simple-Queue-Service_64.svg";
import dynamodb from "./aws-icons/Arch_Amazon-DynamoDB_64.svg";
import alb from "./aws-icons/Arch_Elastic-Load-Balancing_64.svg";
import ec2 from "./aws-icons/Arch_Amazon-EC2_64.svg";
import fargate from "./aws-icons/Arch_AWS-Fargate_64.svg";
import rds from "./aws-icons/Arch_Amazon-RDS_64.svg";
import redis from "./aws-icons/Arch_Amazon-ElastiCache_64.svg";
import s3 from "./aws-icons/Arch_Amazon-Simple-Storage-Service_64.svg";
import sns from "./aws-icons/Arch_Amazon-Simple-Notification-Service_64.svg";
import eventbridge from "./aws-icons/Arch_Amazon-EventBridge_64.svg";
import stepFunctions from "./aws-icons/Arch_AWS-Step-Functions_64.svg";
import textract from "./aws-icons/Arch_Amazon-Textract_64.svg";
import bedrock from "./aws-icons/Arch_Amazon-Bedrock_64.svg";

const AWS_ARCHITECTURE_ICONS: Record<BlockKind, string> = {
  apiGateway,
  alb,
  lambda,
  ec2,
  fargate,
  sqs,
  dynamodb,
  rds,
  redis,
  s3,
  sns,
  eventbridge,
  stepFunctions,
  textract,
  bedrock,
};

export function BlockIcon({ kind, size = 64 }: { kind: BlockKind; size?: number }): ReactElement {
  return (
    <img
      className="aws-icon"
      src={AWS_ARCHITECTURE_ICONS[kind]}
      width={size}
      height={size}
      alt=""
      draggable={false}
    />
  );
}
