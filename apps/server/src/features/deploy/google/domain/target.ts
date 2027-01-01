import { GCP_PROJECT_PATTERN, GCP_REGION_PATTERN, type GcpIdentity, type GcpTarget } from "@bifrost/shared";
import { InvalidInput } from "../../../../shared/errors.js";
import { GCP_REQUIRED } from "./rules.js";

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const hasOnly = (input: Record<string, unknown>, keys: string[]): boolean => Object.keys(input).every((k) => keys.includes(k));

export function parseGcpTarget(input: unknown): GcpTarget | null {
  if (input === null) return null;
  if (!isRecord(input) || !hasOnly(input, ["project", "region"])) throw new InvalidInput("gcp must be {project, region} or null");
  const { project, region } = input;
  if (typeof project !== "string" || !GCP_PROJECT_PATTERN.test(project)) throw new InvalidInput("gcp.project must be a Google Cloud project id");
  if (typeof region !== "string" || !GCP_REGION_PATTERN.test(region)) throw new InvalidInput("gcp.region must look like us-central1");
  return { project, region };
}

export function parseGcpConfirmation(input: unknown): GcpIdentity {
  const filled = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
  if (!isRecord(input) || !hasOnly(input, ["account", "project", "region"])) throw new InvalidInput(GCP_REQUIRED);
  const { account, project, region } = input;
  if (!filled(account) || !filled(project) || !filled(region)) throw new InvalidInput(GCP_REQUIRED);
  return { account, project, region };
}

/** Reads a saved target. Null when it is missing or not valid. */
export function storedGcpTarget(raw: unknown): GcpTarget | null {
  if (!isRecord(raw) || typeof raw.project !== "string" || typeof raw.region !== "string") return null;
  return GCP_PROJECT_PATTERN.test(raw.project) && GCP_REGION_PATTERN.test(raw.region) ? { project: raw.project, region: raw.region } : null;
}

export function storedGcpIdentity(raw: unknown): GcpIdentity | null {
  const target = storedGcpTarget(raw);
  return target && isRecord(raw) && typeof raw.account === "string" ? { account: raw.account, ...target } : null;
}
