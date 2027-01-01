import { AwsBlockHandoff, AwsBlockTerraform, type AwsAccessGrant, type AwsTerraformConnections } from "../../src/blocks/aws/contract.js";
import { AWS_SERVER_BLOCKS } from "../../src/blocks/aws/index.js";
import type { ConnectionTerraform, Output } from "../../src/blocks/contract/terraform.js";
import { externalServiceServer } from "../../src/blocks/external-service/index.js";
import { GoogleBlockHandoff, GoogleBlockTerraform, type GoogleAccessGrant, type GoogleTerraformConnections } from "../../src/blocks/google/contract.js";
import { GCP_SERVER_BLOCKS } from "../../src/blocks/google/index.js";
import type { AwsServerBlocks, GoogleServerBlocks, ServerBlocks } from "../../src/blocks/model.js";
import type { Item } from "../../src/features/terraform/domain/hcl.js";

const connection: ConnectionTerraform = { resources: () => [], summary: () => "", shapes: () => [] };

export class AwsTerraform extends AwsBlockTerraform {
  override readonly connections: AwsTerraformConnections = { consumeQueue: connection };

  resources(): Item[] {
    return [];
  }

  outputs(): Output[] {
    return [];
  }
}

export class GoogleTerraform extends GoogleBlockTerraform {
  override readonly connections: GoogleTerraformConnections = { pubsubPush: connection };

  resources(): Item[] {
    return [];
  }

  outputs(): Output[] {
    return [];
  }

  apis(): readonly string[] {
    return ["run"];
  }
}

export class AwsHandoff extends AwsBlockHandoff {
  doc(): null {
    return null;
  }

  summary(): null {
    return null;
  }
}

export class GoogleHandoff extends GoogleBlockHandoff {
  doc(): null {
    return null;
  }

  summary(): null {
    return null;
  }
}

// @ts-expect-error
export class AwsWithoutResources extends AwsBlockTerraform {
  outputs(): Output[] {
    return [];
  }
}

// @ts-expect-error
export class GoogleWithoutResources extends GoogleBlockTerraform {
  outputs(): Output[] {
    return [];
  }

  apis(): readonly string[] {
    return [];
  }
}

// @ts-expect-error
export class AwsWithoutDoc extends AwsBlockHandoff {
  summary(): null {
    return null;
  }
}

// @ts-expect-error
export class GoogleWithoutDoc extends GoogleBlockHandoff {
  summary(): null {
    return null;
  }
}

export class AwsWithGoogleParts extends AwsTerraform {
  // @ts-expect-error
  apis = (): readonly string[] => ["run"];

  // @ts-expect-error
  serviceAccount = (): boolean => true;
}

export class GoogleWithAwsParts extends GoogleTerraform {
  // @ts-expect-error
  securityGroup = (): boolean => true;

  // @ts-expect-error
  privateNetwork = true;
}

export class GoogleWithArn extends GoogleHandoff {
  // @ts-expect-error
  arn = (): string => "";
}

export const awsGrant: AwsAccessGrant = { env: [], summary: "", statements: [] };
export const googleGrant: GoogleAccessGrant = { env: [], summary: "", roles: [] };
// @ts-expect-error
export const awsGrantWithRoles: AwsAccessGrant = { env: [], summary: "", statements: [], roles: [] };
// @ts-expect-error
export const googleGrantWithStatements: GoogleAccessGrant = { env: [], summary: "", roles: [], statements: [] };
// @ts-expect-error
export const awsWithGoogleConnection: AwsTerraformConnections = { pubsubPush: connection };
// @ts-expect-error
export const googleWithAwsConnection: GoogleTerraformConnections = { consumeQueue: connection };

const { lambda, ...awsWithoutLambda } = AWS_SERVER_BLOCKS;
const { cloudRun, ...googleWithoutCloudRun } = GCP_SERVER_BLOCKS;

export const awsRecord: AwsServerBlocks = { ...awsWithoutLambda, lambda };
export const googleRecord: GoogleServerBlocks = { ...googleWithoutCloudRun, cloudRun };
export const fullRegistry: ServerBlocks = { ...AWS_SERVER_BLOCKS, ...GCP_SERVER_BLOCKS, externalService: externalServiceServer };
// @ts-expect-error
export const awsRecordWithoutLambda: AwsServerBlocks = awsWithoutLambda;
// @ts-expect-error
export const googleRecordWithoutCloudRun: GoogleServerBlocks = googleWithoutCloudRun;
// @ts-expect-error
export const registryWithoutExternalService: ServerBlocks = { ...AWS_SERVER_BLOCKS, ...GCP_SERVER_BLOCKS };
// @ts-expect-error
export const awsRecordWithWrongUnit: AwsServerBlocks = { ...awsWithoutLambda, lambda: AWS_SERVER_BLOCKS.sqs };
// @ts-expect-error
export const awsRecordWithGoogleUnit: AwsServerBlocks = { ...awsWithoutLambda, lambda: cloudRun };
