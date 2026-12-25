import { AWS_PROFILE_PATTERN, AWS_REGION_PATTERN, DESTROY_CONFIRMATION, type DeploySettings, type DeployStartRequest } from "@bifrost/shared";
import { InvalidInput } from "../../../shared/errors.js";

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function onlyKeys(input: Record<string, unknown>, keys: string[]): void {
  const extra = Object.keys(input).find((k) => !keys.includes(k));
  if (extra) throw new InvalidInput(`unknown field ${extra}`);
}

export function parseSettingsBody(input: unknown): DeploySettings {
  if (!isRecord(input)) throw new InvalidInput("body must be an object");
  onlyKeys(input, ["profile", "region", "reviewPlan"]);
  const profile = typeof input.profile === "string" ? input.profile.trim() : "";
  const region = typeof input.region === "string" ? input.region.trim() : "";
  if (!AWS_PROFILE_PATTERN.test(profile)) throw new InvalidInput("profile must be an AWS profile name");
  if (!AWS_REGION_PATTERN.test(region)) throw new InvalidInput("region must look like us-east-1");
  if (input.reviewPlan !== undefined && typeof input.reviewPlan !== "boolean") throw new InvalidInput("reviewPlan must be a boolean");
  return { profile, region, reviewPlan: input.reviewPlan === true };
}

export function parseStartBody(input: unknown): DeployStartRequest {
  if (!isRecord(input)) throw new InvalidInput("body must be an object");
  onlyKeys(input, ["kind", "account", "confirm"]);
  if (input.kind !== "deploy" && input.kind !== "destroy") throw new InvalidInput('kind must be "deploy" or "destroy"');
  if (typeof input.account !== "string" || !/^\d{12}$/.test(input.account)) throw new InvalidInput("account must be the confirmed 12-digit AWS account id");
  if (input.kind === "destroy" && input.confirm !== DESTROY_CONFIRMATION) throw new InvalidInput(`destroy must carry confirm "${DESTROY_CONFIRMATION}", typed by the user`);
  return { kind: input.kind, account: input.account };
}

export function runIdParam(value: string | undefined): string {
  if (!value || !/^[\w-]+$/.test(value)) throw new InvalidInput("run id is invalid");
  return value;
}
