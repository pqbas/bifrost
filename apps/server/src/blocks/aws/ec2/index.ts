import type { AwsServerBlock } from "../../model.js";
import { ec2Handoff } from "./handoff.js";
import { ec2Terraform } from "./terraform.js";

export const ec2Server: AwsServerBlock<"ec2"> = { kind: "ec2", terraform: ec2Terraform, handoff: ec2Handoff };
