import { DomainError } from "#server/shared/errors.js";
import { CloudCheckFailure } from "#server/features/deploy/check/domain/failures.js";
import { isRecord, parseJson, text } from "#server/features/deploy/check/domain/json.js";
import type { CloudPlaces } from "#server/features/deploy/check/domain/model.js";
import { awsCheckFailure } from "../domain/check-failure.js";
import { awsEnv, runAws } from "./aws-cli.js";
import { isNotFound } from "./aws-kinds.js";

const NOT_RUNNABLE: ReadonlySet<number> = new Set([126, 127]);

export type AwsPlace = CloudPlaces["aws"];
type AnswerOrNullIfMissing = unknown;
export type AwsCall = (args: readonly string[]) => Promise<AnswerOrNullIfMissing>;

export function awsCalls(binary: string, { profile, region }: AwsPlace, signal: AbortSignal): AwsCall {
  const env = awsEnv(process.env, { profile, region });
  return async (args) => {
    signal.throwIfAborted();
    const all = [...args, "--output", "json", "--profile", profile, "--region", region];
    const { exitCode, stdout, stderr, interrupted } = await runAws(binary, all, env, undefined, signal).catch((err: unknown) => {
      throw err instanceof DomainError ? new CloudCheckFailure("tool_missing", { binary }) : err;
    });
    signal.throwIfAborted();
    if (interrupted) throw new CloudCheckFailure("no_answer");
    if (NOT_RUNNABLE.has(exitCode)) throw new CloudCheckFailure("tool_missing", { binary });
    if (exitCode === 0) return stdout.trim() ? parseJson(stdout) : {};
    if (isNotFound(stderr)) return null;
    throw awsCheckFailure(stderr, exitCode);
  };
}

export async function confirmAccount(call: AwsCall, { account }: AwsPlace): Promise<void> {
  const current = await call(["sts", "get-caller-identity", "--query", "{account: Account}"]);
  if (!isRecord(current) || !text(current.account)) throw new CloudCheckFailure("check_failed", { reason: "exit code 0" });
  if (account && current.account !== account) throw new CloudCheckFailure("wrong_account");
}
