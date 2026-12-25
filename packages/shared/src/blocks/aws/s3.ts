import { checkName, compact, derivedName, flag, overridesOf, text } from "../fields.js";
import { defineBlock, type Settings } from "../kind.js";

export interface S3Properties {
  kind: "s3";
  bucketName?: string;
  versioning?: boolean;
}

export type S3Settings = Settings<S3Properties, "bucketName">;

const defaults = { versioning: false } as const satisfies Omit<S3Settings, "bucketName">;

export const s3Settings = (p?: S3Properties): S3Settings => ({ ...defaults, ...overridesOf(p) });

export const s3Block = defineBlock<S3Properties, S3Settings>()({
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
    bucketName: derivedName("el bucket"),
    versioning: { type: "boolean", hint: "Guarda versiones de cada objeto.", default: defaults.versioning },
  },
  parse: (i) => compact<S3Properties>({ kind: "s3", bucketName: text(i, "bucketName"), versioning: flag(i, "versioning") }),
  validate: (p, errors) => {
    checkName(errors, "bucketName", p.bucketName, (v) => {
      if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(v)) return "Entre 3 y 63 caracteres, minúsculas, números, puntos y guiones.";
      return v.includes("..") || /^\d+\.\d+\.\d+\.\d+$/.test(v) ? "No puede tener puntos seguidos ni parecer una IP." : null;
    });
  },
  handoff: "config",
  wiring: { targets: { lambda: "s3Notification" }, accessTarget: true, sendReason: "S3 solo notifica a una Lambda cuando se crea un objeto." },
});
