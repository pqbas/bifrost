import { matches, valueAfter, type SecretRule } from "../spans.js";

const NAMES = ["aws_secret_access_key", "aws_session_token", "SecretAccessKey", "SessionToken"];
const SECRET_KEY_LENGTH = 40;

const runs = matches(/[A-Za-z0-9/+]+/);

const looksLikeSecretKey = (run: string): boolean =>
  run.length === SECRET_KEY_LENGTH && !run.startsWith("/") && /[A-Z]/.test(run) && /[a-z]/.test(run) && /[0-9]/.test(run);

export const awsSecretRules: readonly SecretRule[] = [
  matches(/(?<![A-Za-z0-9])(?:AKIA|ASIA)[A-Z0-9]{16}(?![A-Za-z0-9])/),
  valueAfter(`(?:${NAMES.join("|")})(?:\\\\*["'\`])?[ \\t]*[=:][ \\t]*`, "i"),
  (text) => runs(text).filter(([start, end]) => looksLikeSecretKey(text.slice(start, end))),
];

export const awsSecretVariables: readonly string[] = ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"];
