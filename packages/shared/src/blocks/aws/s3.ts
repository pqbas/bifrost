import { checkName, compact, flag, overridesOf, text } from "../fields.js";
import { derivedName } from "./fields.js";
import { defineAwsBlock } from "./contract.js";
import type { Settings } from "../kind.js";

export interface S3Properties {
  kind: "s3";
  bucketName?: string;
  versioning?: boolean;
}

export type S3Settings = Settings<S3Properties, "bucketName">;

const defaults = { versioning: false } as const satisfies Omit<S3Settings, "bucketName">;

export const s3Settings = (p?: S3Properties): S3Settings => ({ ...defaults, ...overridesOf(p) });

export const s3Block = defineAwsBlock<S3Properties, S3Settings>()({
  kind: "s3",
  provider: "aws",
  spec: {
    label: "S3",
    tech: "bucket",
    terraformType: "aws_s3_bucket",
    description: "Object storage bucket.",
    category: "data",
  },
  defaults,
  settings: s3Settings,
  nameField: "bucketName",
  fields: {
    bucketName: derivedName("the bucket"),
    versioning: { type: "boolean", hint: "Keeps versions of each object.", default: defaults.versioning },
  },
  parse: (i) => compact<S3Properties>({ kind: "s3", bucketName: text(i, "bucketName"), versioning: flag(i, "versioning") }),
  validate: (p, errors) => {
    checkName(errors, "bucketName", p.bucketName, (v) => {
      if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(v)) return "3 to 63 characters: lowercase letters, numbers, dots and hyphens.";
      return v.includes("..") || /^\d+\.\d+\.\d+\.\d+$/.test(v) ? "Can't have consecutive dots or look like an IP address." : null;
    });
  },
  handoff: "config",
  wiring: { targets: { lambda: "s3Notification" }, sendReason: "S3 only notifies a Lambda when an object is created." },
});
