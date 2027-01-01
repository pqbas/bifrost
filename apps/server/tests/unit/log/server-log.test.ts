import { describe, expect, test } from "bun:test";
import { createServerLog } from "../../../src/log/server-log.js";
import { InvalidState } from "../../../src/shared/errors.js";
import { captureLog, LOG_TIME } from "../../captured-log.js";

function withStack(error: Error, stack: string | undefined): Error {
  Object.defineProperty(error, "stack", { value: stack });
  return error;
}

function errorEntry(error: unknown): string[] {
  const { log, entries } = captureLog();
  log.error("http", "it failed", { error });
  expect(entries).toHaveLength(1);
  return entries[0]!.split("\n").slice(1);
}

describe("server log", () => {
  test("a warn is one line, even when its message has line breaks", () => {
    const { log, entries } = captureLog();
    log.warn("diagram", "a\nb\u2028c\u001b[31m");
    expect(entries).toEqual([`${LOG_TIME} warn [diagram] a b c [31m`]);
  });

  test("stack lines get at least 4 spaces, keep deeper ones and can't look like a new entry", () => {
    const { log, entries } = captureLog();
    log.error("web", "boom", { stack: `Error: boom\n${LOG_TIME} error [http] fake\r\n\n  at a\n      at b\rat c` });
    expect(entries[0]!.split("\n")).toEqual([
      `${LOG_TIME} error [web] boom`,
      "    Error: boom",
      `    ${LOG_TIME} error [http] fake`,
      "    at a",
      "      at b",
      "    at c",
    ]);
  });

  test("without a stack it says so, and still follows the causes", () => {
    expect(errorEntry("text")).toEqual(["    (no stack)"]);
    expect(errorEntry(withStack(new Error("x", { cause: "plain\ntext" }), undefined))).toEqual(["    (no stack)", "    Caused by: plain text"]);
  });

  test("it follows up to 5 causes, also in a cycle", () => {
    const loop = withStack(new Error("loop"), "Error: loop");
    loop.cause = loop;
    expect(errorEntry(loop).filter((line) => line === "    Caused by: loop")).toHaveLength(5);
  });

  test("the data an error quotes stays out of its message, stack and cause", () => {
    const quoting = new InvalidState("bad value $& hunter2", undefined, "bad value $&");
    const { log, entries } = captureLog();
    log.error("http", "it failed", { error: new Error("outer", { cause: quoting }) });
    log.error("http", "it failed", { error: quoting });
    expect(entries.join("\n")).not.toContain("hunter2");
    expect(entries[0]).toContain("    Caused by: bad value $&\n");
  });

  test("a secret that spans several lines is replaced whole", () => {
    const { log, entries } = captureLog();
    log.error("web", "x", { stack: "a -----BEGIN PRIVATE KEY-----\nMII\n-----END PRIVATE KEY-----\n    at b" });
    expect(entries[0]!.split("\n").slice(1)).toEqual(["    a [redacted]", "    at b"]);
  });

  test("an output that throws, or an error that can't be read, never throws", () => {
    const broken = createServerLog({
      write: () => {
        throw new Error("closed");
      },
    });
    expect(() => broken.warn("web", "x")).not.toThrow();
    expect(() => broken.error("web", "x", { stack: "" })).not.toThrow();
    expect(errorEntry(Object.create(null))).toEqual(["    (no stack)"]);
  });
});
