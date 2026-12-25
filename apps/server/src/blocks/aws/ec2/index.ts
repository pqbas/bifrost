import type { ServerBlock } from "../../model.js";
import { ec2Handoff } from "./handoff.js";
import { ec2Terraform } from "./terraform.js";

export const ec2Server: ServerBlock = { kind: "ec2", terraform: ec2Terraform, handoff: ec2Handoff };
