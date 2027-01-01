import { describe, expect, test } from "bun:test";
import { WEB_CRASH_MESSAGE_MAX, WEB_CRASH_STACK_MAX } from "@bifrost/shared";
import { crashReportOf } from "../src/shell/crash-report";

const withStack = (stack: string | undefined): Error => Object.defineProperty(new Error("x"), "stack", { value: stack });

describe("message of a crash report", () => {
  const messageOf = (error: unknown): string => crashReportOf(error).message;

  test("it is the message of the error or the thrown value as text", () => {
    expect([messageOf(new Error("boom")), messageOf("text"), messageOf(null)]).toEqual(["boom", "text", "null"]);
  });

  test("a blank one, or a value that can't be turned into text, is unknown", () => {
    expect([messageOf(new Error(" \n")), messageOf(""), messageOf(Object.create(null))]).toEqual(["Unknown error", "Unknown error", "Unknown error"]);
  });

  test("it is cut at a space, keeping a word that ends exactly at the limit", () => {
    const full = "a".repeat(WEB_CRASH_MESSAGE_MAX);
    expect(messageOf(full)).toBe(full);
    expect(messageOf(`${full} secret`)).toBe(full);
    expect(messageOf(`start ${full}`)).toBe("start");
    expect(messageOf(`${full}a`)).toBe("Message too long");
    expect(messageOf(` ${full}`)).toBe("Message too long");
  });
});

describe("stack of a crash report", () => {
  const stackOf = (error: unknown): string => crashReportOf(error).stack;

  test("without one it is empty", () => {
    expect([stackOf("text"), stackOf(withStack(undefined))]).toEqual(["", ""]);
  });

  test("it keeps the whole lines that fit", () => {
    const full = "a".repeat(WEB_CRASH_STACK_MAX);
    expect(stackOf(withStack(full))).toBe(full);
    expect(stackOf(withStack(`${full}\nb`))).toBe(full);
    expect(stackOf(withStack(`first\n${full}`))).toBe("first");
    expect(stackOf(withStack(`${full}a`))).toBe("");
  });
});
