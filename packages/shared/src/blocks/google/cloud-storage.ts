import { checkName, choice, compact, flag, overridesOf, text } from "../fields.js";
import { derivedGoogleName } from "./names.js";
import { defineGoogleBlock } from "./contract.js";
import type { Settings } from "../kind.js";
import { bucketNameLimits } from "./names.js";

export const CLOUD_STORAGE_CLASSES = ["STANDARD", "NEARLINE", "COLDLINE"] as const;
export type CloudStorageClass = (typeof CLOUD_STORAGE_CLASSES)[number];

export interface CloudStorageProperties {
  kind: "cloudStorage";
  bucketName?: string;
  storageClass?: CloudStorageClass;
  versioning?: boolean;
}

export type CloudStorageSettings = Settings<CloudStorageProperties, "bucketName">;

const defaults = { storageClass: "STANDARD", versioning: false } as const satisfies Omit<CloudStorageSettings, "bucketName">;

export const cloudStorageSettings = (p?: CloudStorageProperties): CloudStorageSettings => ({ ...defaults, ...overridesOf(p) });

function bucketNameProblem(name: string): string | null {
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(name)) return "3 to 63 lowercase letters, numbers or hyphens, starting and ending with a letter or number.";
  return name.startsWith("goog") || name.includes("google") ? "It can't start with goog or contain google." : null;
}

export const cloudStorageBlock = defineGoogleBlock<CloudStorageProperties, CloudStorageSettings>()({
  kind: "cloudStorage",
  provider: "gcp",
  spec: {
    label: "Cloud Storage",
    tech: "bucket",
    terraformType: "google_storage_bucket",
    description: "Private bucket for files.",
    category: "data",
  },
  defaults,
  settings: cloudStorageSettings,
  nameField: "bucketName",
  derivedName: bucketNameLimits,
  fields: {
    bucketName: { ...derivedGoogleName("the bucket"), hint: "Name of the bucket, unique in all of Google Cloud. If empty, it's derived from the Google Cloud project, the project and the block names." },
    storageClass: { type: "enum", hint: "Storage class of new objects.", values: CLOUD_STORAGE_CLASSES, default: defaults.storageClass },
    versioning: { type: "boolean", hint: "Keeps previous versions of each object.", default: defaults.versioning },
  },
  parse: (i) =>
    compact<CloudStorageProperties>({
      kind: "cloudStorage",
      bucketName: text(i, "bucketName"),
      storageClass: choice(i, "storageClass", CLOUD_STORAGE_CLASSES),
      versioning: flag(i, "versioning"),
    }),
  validate: (p, errors) => {
    checkName(errors, "bucketName", p.bucketName, bucketNameProblem);
    if (p.storageClass !== undefined && !CLOUD_STORAGE_CLASSES.includes(p.storageClass)) errors.storageClass = "Unsupported storage class.";
  },
  handoff: "config",
  wiring: { targets: { eventarc: "eventarcSource" } },
});
