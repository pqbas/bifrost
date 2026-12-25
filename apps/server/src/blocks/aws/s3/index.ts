import type { ServerBlock } from "../../model.js";
import { s3Handoff } from "./handoff.js";
import { s3Terraform } from "./terraform.js";

export const s3Server: ServerBlock = { kind: "s3", terraform: s3Terraform, handoff: s3Handoff };
