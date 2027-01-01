import { AWS_BLOCKS, type AwsKind, type BlockKind } from "@bifrost/shared";
import type { Item } from "#server/features/terraform/domain/hcl.js";
import type { Output } from "../contract/terraform.js";
import { AwsBlockHandoff, AwsBlockTerraform } from "./contract.js";
import { awsExternalService } from "./external-service.js";
import { AWS_SERVER_BLOCKS } from "./index.js";

export interface AwsSide {
  readonly terraform: Pick<AwsBlockTerraform, "securityGroup" | "privateNetwork" | "roleNoun">;
  readonly handoff: Pick<AwsBlockHandoff, "arn">;
}

class NothingOnAwsTerraform extends AwsBlockTerraform {
  resources(): Item[] {
    return [];
  }

  outputs(): Output[] {
    return [];
  }
}

class NothingOnAwsHandoff extends AwsBlockHandoff {
  doc(): null {
    return null;
  }

  summary(): null {
    return null;
  }
}

const NOTHING_ON_AWS: AwsSide = { terraform: new NothingOnAwsTerraform(), handoff: new NothingOnAwsHandoff() };

const isAws = (kind: BlockKind): kind is AwsKind => Object.hasOwn(AWS_BLOCKS, kind);

export function awsSide(kind: BlockKind): AwsSide {
  if (isAws(kind)) return AWS_SERVER_BLOCKS[kind];
  if (kind === "externalService") return { ...NOTHING_ON_AWS, handoff: awsExternalService.handoff };
  return NOTHING_ON_AWS;
}
