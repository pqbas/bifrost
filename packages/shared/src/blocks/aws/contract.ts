import type { BlockDefinition, BlockSpec, BlockWiring } from "../kind.js";

export type AwsConnectionKind = "apiRoute" | "apiToAlb" | "albTarget" | "consumeQueue" | "snsSubscription" | "eventTarget" | "s3Notification" | "sfnInvoke";

export type AwsTerraformType = `aws_${string}` | "";

export interface AwsBlockSpec extends BlockSpec {
  readonly terraformType: AwsTerraformType;
}

export interface AwsWiring<P> extends BlockWiring<P, "access" | AwsConnectionKind> {
  readonly compute?: true;
  readonly receiveReason?: string;
  readonly sendReason?: string;
}

export interface AwsBlockDefinition<P extends { kind: string }, S> extends BlockDefinition<P, S> {
  readonly provider: "aws";
  readonly spec: AwsBlockSpec;
  readonly wiring: AwsWiring<P>;
}

export const defineAwsBlock =
  <P extends { kind: string }, S>() =>
  <const D extends AwsBlockDefinition<P, S>>(definition: D): D =>
    definition;
