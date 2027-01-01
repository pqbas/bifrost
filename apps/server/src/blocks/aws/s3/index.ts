import type { AwsServerBlock } from "#server/blocks/model.js";
import { s3Handoff } from "./handoff.js";
import { s3Terraform } from "./terraform.js";

export const s3Server: AwsServerBlock<"s3"> = { kind: "s3", terraform: s3Terraform, handoff: s3Handoff };
