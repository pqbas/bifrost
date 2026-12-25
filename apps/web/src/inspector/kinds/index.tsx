import type { ComponentType, ReactElement } from "react";
import type { BlockKind, PropertiesOf } from "@bifrost/shared";
import { albSpec } from "./alb";
import { ApiGatewayForm } from "./api-gateway";
import { bedrockSpec } from "./bedrock";
import type { FormProps, KindFormProps } from "./context";
import { DynamodbForm } from "./dynamodb";
import { ec2Spec } from "./ec2";
import { eventbridgeSpec } from "./eventbridge";
import { fargateSpec } from "./fargate";
import { LambdaForm } from "./lambda";
import { rdsSpec } from "./rds";
import { redisSpec } from "./redis";
import { s3Spec } from "./s3";
import { snsSpec } from "./sns";
import { SpecForm, type FormSpec } from "./spec-form";
import { SqsForm } from "./sqs";
import { stepFunctionsSpec } from "./step-functions";
import { textractSpec } from "./textract";

function own<K extends BlockKind>(kind: K, Form: ComponentType<FormProps<PropertiesOf<K>>>): ComponentType<KindFormProps> {
  return function OwnForm({ properties, context, onCommit }: KindFormProps): ReactElement {
    const mine = properties?.kind === kind ? (properties as PropertiesOf<K>) : undefined;
    return <Form properties={mine} context={context} onCommit={onCommit as (p: PropertiesOf<K> | undefined) => void} />;
  };
}

function fromSpec(kind: BlockKind, spec: FormSpec): ComponentType<KindFormProps> {
  return function SpecKindForm(props: KindFormProps): ReactElement {
    return <SpecForm kind={kind} spec={spec} {...props} />;
  };
}

export const BLOCK_FORMS: Readonly<Record<BlockKind, ComponentType<KindFormProps>>> = {
  apiGateway: own("apiGateway", ApiGatewayForm),
  alb: fromSpec("alb", albSpec),
  lambda: own("lambda", LambdaForm),
  ec2: fromSpec("ec2", ec2Spec),
  fargate: fromSpec("fargate", fargateSpec),
  dynamodb: own("dynamodb", DynamodbForm),
  rds: fromSpec("rds", rdsSpec),
  redis: fromSpec("redis", redisSpec),
  s3: fromSpec("s3", s3Spec),
  sqs: own("sqs", SqsForm),
  sns: fromSpec("sns", snsSpec),
  eventbridge: fromSpec("eventbridge", eventbridgeSpec),
  stepFunctions: fromSpec("stepFunctions", stepFunctionsSpec),
  textract: fromSpec("textract", textractSpec),
  bedrock: fromSpec("bedrock", bedrockSpec),
};

export type { BlockContext, KindFormProps } from "./context";
