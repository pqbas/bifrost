import { afterAll, beforeEach, expect, test } from "bun:test";
import { readSetup, saveSetup, type SetupGuideState } from "../src/setup/storage";

const KEY = "bifrost.setupGuide";
const FRESH: SetupGuideState = { clouds: [], step: "welcome", complete: false };
const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
const items = new Map<string, string>();

const store = (value: unknown): void => void items.set(KEY, JSON.stringify(value));
const stored = (): unknown => JSON.parse(items.get(KEY) ?? "null");

beforeEach(() => {
  items.clear();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    writable: true,
    value: { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) },
  });
});

afterAll(() => {
  if (original) Object.defineProperty(globalThis, "localStorage", original);
  else Reflect.deleteProperty(globalThis, "localStorage");
});

test("a missing value, invalid JSON or something that isn't an object is fresh", () => {
  expect(readSetup()).toEqual(FRESH);
  items.set(KEY, "{nope");
  expect(readSetup()).toEqual(FRESH);
  store(7);
  expect(readSetup()).toEqual(FRESH);
});

test("each field is read by itself, without unknown or repeated clouds", () => {
  store({ clouds: ["gcp", "azure", "aws", "gcp"], step: "ready", complete: "yes" });
  expect(readSetup()).toEqual({ clouds: ["aws", "gcp"], step: "ready", complete: false });
  store({ clouds: ["aws"], step: "nope", complete: true });
  expect(readSetup()).toEqual({ clouds: ["aws"], step: "welcome", complete: true });
});

test("without clouds the step is welcome", () => {
  store({ clouds: ["azure"], step: "tools", complete: true });
  expect(readSetup()).toEqual({ clouds: [], step: "welcome", complete: true });
});

test("with storage that throws, what was saved is kept in memory until a write works", () => {
  const working = globalThis.localStorage;
  const refuse = (): never => {
    throw new Error("storage is blocked");
  };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get: refuse });
  expect(readSetup()).toEqual(FRESH);
  saveSetup({ clouds: ["aws"], step: "tools" });
  expect(readSetup()).toEqual({ clouds: ["aws"], step: "tools", complete: false });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true, value: working });
  saveSetup({ step: "ready" });
  expect(stored()).toEqual({ clouds: ["aws"], step: "ready", complete: false });
  store({ clouds: ["gcp"], step: "tools", complete: false });
  expect(readSetup().clouds).toEqual(["gcp"]);
});

test("a patch keeps what another window saved, and complete never goes back", () => {
  store({ clouds: ["gcp"], step: "tools", complete: true });
  saveSetup({ step: "ready", complete: false });
  expect(stored()).toEqual({ clouds: ["gcp"], step: "ready", complete: true });
});
