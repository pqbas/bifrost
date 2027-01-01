import {
  DESTROY_CONFIRMATION,
  type DeployStartRequest,
  type UpdateDeploySettingsRequest,
} from "@bifrost/shared";
import { InvalidInput } from "../../../shared/errors.js";
import { parseAccount, parseAwsTarget } from "../aws/domain/target.js";
import { parseGcpConfirmation, parseGcpTarget } from "../google/domain/target.js";

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function onlyKeys(input: Record<string, unknown>, keys: string[]): void {
  const extra = Object.keys(input).find((k) => !keys.includes(k));
  if (extra) throw new InvalidInput(`unknown field ${extra}`);
}

export function parseSettingsBody(input: unknown): UpdateDeploySettingsRequest {
  if (!isRecord(input)) throw new InvalidInput("body must be an object");
  onlyKeys(input, ["profile", "region", "reviewPlan", "gcp"]);
  const aws = parseAwsTarget(input);
  if (input.reviewPlan !== undefined && typeof input.reviewPlan !== "boolean") throw new InvalidInput("reviewPlan must be a boolean");
  return { ...aws, reviewPlan: input.reviewPlan === true, ...(input.gcp === undefined ? {} : { gcp: parseGcpTarget(input.gcp) }) };
}

export function parseStartBody(input: unknown): DeployStartRequest {
  if (!isRecord(input)) throw new InvalidInput("body must be an object");
  onlyKeys(input, ["kind", "account", "gcp", "confirm"]);
  if (input.kind !== "deploy" && input.kind !== "destroy") throw new InvalidInput('kind must be "deploy" or "destroy"');
  const gcp = input.gcp === undefined ? undefined : parseGcpConfirmation(input.gcp);
  const account = input.account === undefined ? undefined : parseAccount(input.account);
  if (input.kind === "destroy" && input.confirm !== DESTROY_CONFIRMATION) throw new InvalidInput(`destroy must carry confirm "${DESTROY_CONFIRMATION}", typed by the user`);
  return { kind: input.kind, ...(account === undefined ? {} : { account }), ...(gcp ? { gcp } : {}) };
}

export function runIdParam(value: string | undefined): string {
  if (!value || !/^[\w-]+$/.test(value)) throw new InvalidInput("run id is invalid");
  return value;
}
