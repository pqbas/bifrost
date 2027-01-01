import { DEFAULT_AWS_PROFILE, DEFAULT_AWS_REGION, type AwsIdentity, type AwsTarget } from "@bifrost/shared";
import { InvalidInput, InvalidState } from "#server/shared/errors.js";
import type { AwsAccounts, SecretValues } from "../domain/ports.js";
import { cleanEnv, type BaseEnv } from "#server/features/deploy/adapters/process-env.js";
import { awsVariables } from "./env.js";

const INSTALL_HINT = "Install the AWS CLI or set BIFROST_AWS_BIN.";
const TIMEOUT_MS = 30_000;
const MESSAGE_MAX = 400;

export const awsEnv = (base: BaseEnv, aws: AwsTarget): Record<string, string> => ({ ...cleanEnv(base), ...awsVariables(aws) });

function spawnAws(binary: string, args: string[], env: Record<string, string>, input: string | undefined, signal: AbortSignal | undefined) {
  try {
    return Bun.spawn([binary, ...args], { env, stdin: input === undefined ? "ignore" : new Blob([input]), stdout: "pipe", stderr: "pipe", timeout: TIMEOUT_MS, ...(signal ? { signal } : {}) });
  } catch {
    throw new InvalidState(`Could not run "${binary}". ${INSTALL_HINT}`, undefined, `Could not run the AWS CLI. ${INSTALL_HINT}`);
  }
}

export interface AwsResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  interrupted: boolean;
}

export async function runAws(binary: string, args: string[], env: Record<string, string>, input?: string, signal?: AbortSignal): Promise<AwsResult> {
  const proc = spawnAws(binary, args, env, input, signal);
  const [stdout, stderr, exitCode] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return { exitCode, stdout, stderr, interrupted: proc.signalCode !== null };
}

const firstLines = (text: string): string =>
  text.trim().split("\n").filter(Boolean).slice(0, 3).join(" ").slice(0, MESSAGE_MAX).replace(/^aws:\s*/, "").replace(/[.\s]+$/, "");

export class AwsCli implements AwsAccounts {
  constructor(private readonly binary: string) {}

  async profiles(): Promise<string[]> {
    const env = awsEnv(process.env, { profile: DEFAULT_AWS_PROFILE, region: DEFAULT_AWS_REGION });
    const { exitCode, stdout } = await runAws(this.binary, ["configure", "list-profiles"], env);
    const names = exitCode === 0 ? stdout.split("\n").map((l) => l.trim()).filter(Boolean) : [];
    return [...new Set([DEFAULT_AWS_PROFILE, ...names])].sort((a, b) => (a === DEFAULT_AWS_PROFILE ? -1 : b === DEFAULT_AWS_PROFILE ? 1 : a.localeCompare(b)));
  }

  async identity(target: AwsTarget): Promise<AwsIdentity> {
    const env = awsEnv(process.env, target);
    const { exitCode, stdout, stderr } = await runAws(
      this.binary,
      ["sts", "get-caller-identity", "--output", "json", "--profile", target.profile, "--region", target.region],
      env,
    );
    if (exitCode !== 0)
      throw new InvalidInput(
        `Could not validate the profile "${target.profile}": ${firstLines(stderr) || `the AWS CLI exited with code ${exitCode}`}. If the session expired, run "aws login --profile ${target.profile}" (or "aws sso login --profile ${target.profile}" if you use SSO) and try again.`,
      );
    const parsed = JSON.parse(stdout) as { Account?: unknown; Arn?: unknown };
    if (typeof parsed.Account !== "string") throw new InvalidInput(`The AWS CLI did not return the account for the profile "${target.profile}".`);
    return { account: parsed.Account, arn: typeof parsed.Arn === "string" ? parsed.Arn : "" };
  }
}

export class AwsCliSecrets implements SecretValues {
  constructor(private readonly binary: string) {}

  async put(target: AwsTarget, secretArn: string, value: string): Promise<void> {
    const env = awsEnv(process.env, target);
    const input = JSON.stringify({ SecretId: secretArn, SecretString: value });
    const { exitCode, stderr } = await runAws(
      this.binary,
      ["secretsmanager", "put-secret-value", "--cli-input-json", "file:///dev/stdin", "--output", "json", "--profile", target.profile, "--region", target.region],
      env,
      input,
    );
    if (exitCode === 0) return;
    const reason = stderr.includes(value) ? "" : firstLines(stderr);
    throw new InvalidInput(`Could not store the key in Secrets Manager: ${reason || `the AWS CLI exited with code ${exitCode}`}.`);
  }
}
