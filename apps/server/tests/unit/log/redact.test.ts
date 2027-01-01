import { describe, expect, test } from "bun:test";
import { createRedactor } from "../../../src/log/redact.js";

const X16 = "a1B2c3D4e5F6g7H8";
const RUN_40 = `${X16}${X16}abcdEF12`;
const redact = createRedactor({ env: () => ({}) });
const pem = (label: string, lineBreak: string): string => [`-----BEGIN ${label}-----`, "MIIabc", "xyz", `-----END ${label}-----`].join(lineBreak);

describe("secrets with a known shape", () => {
  const cases: ReadonlyArray<readonly [name: string, text: string, expected: string]> = [
    ...["sk-", "sk_live_", "sk_test_", "rk_live_", "rk_test_", "whsec_", "napi_", "sbp_", "sb_secret_", "ya29.", "1//", "GOCSPX-", "AIza"].map(
      (prefix) => [`word ${prefix}`, `key ${prefix}${X16}. End`, "key [redacted]. End"] as const,
    ),
    ["a short word", `sk-${X16.slice(1)}`, `sk-${X16.slice(1)}`],
    ["a prefix inside a word", `task-${X16}`, `task-${X16}`],
    ["a JSON Web Token", "t=eyJhbGci.eyJzdWIi.c2ln-_x.", "t=[redacted]."],
    ["an AWS access key id", `(AKIA${"A1".repeat(8)})`, "([redacted])"],
    ["a longer id", `AKIA${"A1".repeat(8)}Z`, `AKIA${"A1".repeat(8)}Z`],
    ["a bare value", "aws_secret_access_key = short, next", "aws_secret_access_key = [redacted], next"],
    ["a quoted name and value", `{"SecretAccessKey": "a b", "x": 1}`, `{"SecretAccessKey": "[redacted]", "x": 1}`],
    ["escaped quotes", String.raw`{\"sessiontoken\":\"a,b\",\"x\":1}`, String.raw`{\"sessiontoken\":\"[redacted]\",\"x\":1}`],
    ["a value without its closing quote", "AWS_SESSION_TOKEN='a b\nnext", "AWS_SESSION_TOKEN='[redacted]\nnext"],
    ["an empty value", `SessionToken: "" x`, `SessionToken: "" x`],
    ["Bearer", "authorization: bEaReR  abc; x", "authorization: bEaReR  [redacted]; x"],
    ["Bearer twice", "Bearer Bearer abc", "Bearer [redacted] [redacted]"],
    ["a run of 40", `'${RUN_40}'`, "'[redacted]'"],
    ["a run of 39", RUN_40.slice(1), RUN_40.slice(1)],
    ["a run of 41", `${RUN_40}a`, `${RUN_40}a`],
    ["a path of 40", `/${RUN_40.slice(1)}`, `/${RUN_40.slice(1)}`],
    ["a hash of 40", "a1".repeat(20), "a1".repeat(20)],
    ["a private key", `a ${pem("PRIVATE KEY", "\n")} b`, "a [redacted] b"],
    ["an RSA key with written line breaks", `a ${pem("RSA PRIVATE KEY", "\\n")} b`, "a [redacted] b"],
    ["a private key without its end", "a -----BEGIN PRIVATE KEY-----\nMII\n at x", "a [redacted]"],
    ["overlapping secrets", `Bearer sk-${X16}`, "Bearer [redacted]"],
  ];
  test.each(cases)("%s", (_name, text, expected) => {
    expect(redact(text)).toBe(expected);
  });
});

describe("exact secrets", () => {
  test("the token, long saved keys and environment credentials go away, even inside a word", () => {
    const exact = createRedactor({ token: () => "tok", savedKeys: () => ["saved-key", "short"], env: () => ({ AWS_SESSION_TOKEN: "env-value", HOME: "/home/person" }) });
    expect(exact("xtokx saved-key1 short env-value /home/person")).toBe("x[redacted]x [redacted]1 short [redacted] /home/person");
  });

  test("a source that throws leaves the other rules working", () => {
    const failing = createRedactor({
      token: () => "the-token",
      savedKeys: () => {
        throw new Error("unreadable");
      },
      env: () => ({}),
    });
    expect(failing(`the-token sk-${X16}`)).toBe("[redacted] [redacted]");
  });
});
