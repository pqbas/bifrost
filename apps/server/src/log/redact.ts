import { awsSecretRules, awsSecretVariables } from "./aws/secrets.js";
import { googleSecretRules, googleSecretVariables } from "./google/secrets.js";
import { exactValue, matches, replaceSpans, valueAfter, wordsStartingWith, type SecretRule } from "./spans.js";

export interface SecretSources {
  token?: () => string;
  savedKeys?: () => readonly string[];
  env?: () => Readonly<Record<string, string | undefined>>;
}

const MIN_READABLE_REPLACEMENT = 8;

const PATTERN_RULES: readonly SecretRule[] = [
  wordsStartingWith(["sk-", "sk_live_", "sk_test_", "rk_live_", "rk_test_", "whsec_", "napi_", "sbp_", "sb_secret_"]),
  matches(/(?<![A-Za-z0-9])eyJ[A-Za-z0-9_-]*\.eyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_.-]*[A-Za-z0-9_-]/),
  valueAfter("Bearer +", "i"),
  ...awsSecretRules,
  ...googleSecretRules,
];

const SECRET_VARIABLES = [...awsSecretVariables, ...googleSecretVariables];

const longEnough = (value: string | undefined): value is string => value !== undefined && value.length >= MIN_READABLE_REPLACEMENT;

function valuesOrNone(source: () => readonly string[]): readonly string[] {
  try {
    return source();
  } catch {
    return [];
  }
}

export function createRedactor({ token = () => "", savedKeys = () => [], env = () => process.env }: SecretSources): (text: string) => string {
  const sources = [
    () => [token()],
    () => savedKeys().filter(longEnough),
    () => {
      const variables = env();
      return SECRET_VARIABLES.map((name) => variables[name]).filter(longEnough);
    },
  ];
  return (text) => replaceSpans(text, [...PATTERN_RULES, ...sources.flatMap(valuesOrNone).map(exactValue)].flatMap((rule) => rule(text)));
}
