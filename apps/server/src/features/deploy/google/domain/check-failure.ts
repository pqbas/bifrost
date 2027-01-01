import type { CloudCheckCode } from "@bifrost/shared";
import { DomainError } from "#server/shared/errors.js";
import { CloudCheckFailure } from "#server/features/deploy/check/domain/failures.js";
import { GoogleCheckFailed } from "./errors.js";

export function googleCheckFailure(err: unknown, binary: string): CloudCheckFailure {
  if (err instanceof CloudCheckFailure) return err;
  if (err instanceof GoogleCheckFailed) return new CloudCheckFailure(err.unreachable ? "no_answer" : "check_failed", { reason: err.reason });
  switch (err instanceof DomainError ? err.code : undefined) {
    case "gcloud_missing":
      return new CloudCheckFailure("tool_missing", { binary });
    case "gcloud_login_required":
      return new CloudCheckFailure("login_required");
    case "gcp_project_inaccessible":
      return new CloudCheckFailure("wrong_account");
    default:
      return new CloudCheckFailure("check_failed");
  }
}

const API_DISABLED = /SERVICE_DISABLED|has not been used in project .* before or it is disabled/i;

export const isApiDisabled = (message: string): boolean => API_DISABLED.test(message);

const TERRAFORM_CODES: readonly (readonly [CloudCheckCode, RegExp])[] = [
  ["login_required", /could not find default credentials|invalid_grant|reauth|invalid authentication credentials|Error 401|token.*expired/i],
  ["access_denied", /Error 403|PERMISSION_DENIED|permission .*denied|does not have .*permission/i],
  ["no_answer", /timed? ?out|deadline exceeded|connection (refused|reset|aborted)|network is unreachable|no such host|failed to (query available provider packages|install provider)/i],
];

export function googleTerraformFailure(output: string, exitCode: number): CloudCheckFailure {
  const code = TERRAFORM_CODES.find(([, pattern]) => pattern.test(output))?.[0];
  return code ? new CloudCheckFailure(code) : new CloudCheckFailure("check_failed", { reason: `exit code ${exitCode}` });
}
