import type { CloudCheckCode } from "@bifrost/shared";
import { CloudCheckFailure } from "#server/features/deploy/check/domain/failures.js";

const CODES: readonly (readonly [CloudCheckCode, RegExp])[] = [
  [
    "login_required",
    /unable to locate credentials|partial credentials|no valid credential sources|expired|InvalidClientTokenId|UnrecognizedClient|InvalidAccessKeyId|SignatureDoesNotMatch|AuthFailure|(aws|sso) login|sso (token|session)|config profile .* could not be found|failed to (get shared config profile|refresh cached credentials)/i,
  ],
  ["access_denied", /AccessDenied|Unauthorized|AuthorizationError|not authorized|\(403\)|StatusCode: 403/i],
  ["no_answer", /could not connect|connect timeout|read timeout|timed? ?out|connection (was closed|refused|reset|aborted)|network is unreachable|no such host|could not resolve|failed to (query available provider packages|install provider)/i],
];

export function awsCheckFailure(output: string, exitCode: number): CloudCheckFailure {
  const code = CODES.find(([, pattern]) => pattern.test(output))?.[0];
  return code ? new CloudCheckFailure(code) : new CloudCheckFailure("check_failed", { reason: `exit code ${exitCode}` });
}
