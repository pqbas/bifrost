import { DEFAULT_AWS_PROFILE, DEFAULT_AWS_REGION, type AwsIdentity, type AwsTarget } from "@bifrost/shared";
import { InvalidInput, InvalidState } from "../../../shared/errors.js";
import type { AwsAccounts } from "../domain/ports.js";
import { awsEnv } from "./process-env.js";

const TIMEOUT_MS = 30_000;
const MESSAGE_MAX = 400;

async function runAws(binary: string, args: string[], env: Record<string, string>): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  let proc: ReturnType<typeof Bun.spawn<"ignore", "pipe", "pipe">>;
  try {
    proc = Bun.spawn([binary, ...args], { env, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: TIMEOUT_MS });
  } catch {
    throw new InvalidState(`Could not run "${binary}". Install the AWS CLI or set BIFROST_AWS_BIN.`);
  }
  const [stdout, stderr, exitCode] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return { exitCode, stdout, stderr };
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
