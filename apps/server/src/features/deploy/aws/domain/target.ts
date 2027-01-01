import { AWS_PROFILE_PATTERN, AWS_REGION_PATTERN, type AwsTarget } from "@bifrost/shared";
import { InvalidInput } from "../../../../shared/errors.js";
import { ACCOUNT_REQUIRED } from "./rules.js";

type Fields = Readonly<Record<string, unknown>>;

export function parseAwsTarget(input: Fields): AwsTarget {
  const profile = typeof input.profile === "string" ? input.profile.trim() : "";
  const region = typeof input.region === "string" ? input.region.trim() : "";
  if (!AWS_PROFILE_PATTERN.test(profile)) throw new InvalidInput("profile must be an AWS profile name");
  if (!AWS_REGION_PATTERN.test(region)) throw new InvalidInput("region must look like us-east-1");
  return { profile, region };
}

export function parseAccount(input: unknown): string {
  if (typeof input !== "string" || !/^\d{12}$/.test(input)) throw new InvalidInput(ACCOUNT_REQUIRED);
  return input;
}

/** Reads a saved target. Null when it is missing or not valid. */
export function storedAwsTarget({ profile, region }: Fields): AwsTarget | null {
  if (typeof profile !== "string" || typeof region !== "string") return null;
  return AWS_PROFILE_PATTERN.test(profile) && AWS_REGION_PATTERN.test(region) ? { profile, region } : null;
}
