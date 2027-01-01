import { expect, test } from "bun:test";
import { WEB_CRASH_API } from "@bifrost/shared";
import { createApp } from "../../src/main.js";
import { captureLog } from "../captured-log.js";
import { FakeUnitOfWork } from "../fakes.js";

const LIMIT = 131_072;

function setup() {
  const { log, entries } = captureLog();
  const app = createApp(new FakeUnitOfWork(), { log: false, serverLog: log });
  const post = async (body: string | ReadableStream<Uint8Array>, headers: Record<string, string> = {}) => {
    const res = await app.request(WEB_CRASH_API, { method: "POST", headers: { "content-type": "application/json", ...headers }, body });
    const text = await res.text();
    return { status: res.status, error: text ? (JSON.parse(text) as { error: string }).error : null };
  };
  return { post, entries };
}

const reportOf = (bytes: number): string => {
  const empty = JSON.stringify({ message: "boom", stack: "", extra: "" }).length;
  return JSON.stringify({ message: "boom", stack: "", extra: "x".repeat(bytes - empty) });
};

const streamed = (text: string): ReadableStream<Uint8Array> => new Blob([text]).stream();

test("a body of exactly the limit is accepted, and one more byte is not, with or without its length", async () => {
  const { post, entries } = setup();
  expect(await post(streamed(reportOf(LIMIT)))).toEqual({ status: 204, error: null });
  const tooLarge = { status: 413, error: "The crash report is too large." };
  expect(await post(streamed(reportOf(LIMIT + 1)))).toEqual(tooLarge);
  expect(await post("{}", { "content-length": String(LIMIT + 1) })).toEqual(tooLarge);
  expect(entries).toHaveLength(1);
  expect(entries[0]).not.toContain("xxx");
});

test("errors are checked in order: size, JSON, object, message, stack", async () => {
  const { post, entries } = setup();
  expect((await post("x".repeat(LIMIT + 1))).status).toBe(413);
  expect((await post("")).error).toBe("body must be JSON");
  expect((await post("[]")).error).toBe("The crash report must be an object.");
  expect((await post(JSON.stringify({ message: " ", stack: 1 }))).error).toBe("message must be a string of 1 to 2000 characters");
  expect((await post(JSON.stringify({ message: "a", stack: 1 }))).error).toBe("stack must be a string of up to 16000 characters");
  expect(entries).toEqual([]);
});
