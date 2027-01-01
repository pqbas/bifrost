import { afterAll, beforeAll, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { ToolStatusResponse, ToolsResponse } from "@bifrost/shared";

let parse: (value: unknown) => ToolsResponse | null;

beforeAll(async () => {
  GlobalRegistrator.register({ url: "http://127.0.0.1:47210/" });
  parse = (await import("../src/system/tools-request")).parseToolsResponse;
});

afterAll(() => GlobalRegistrator.unregister());

const TOOL: ToolStatusResponse = {
  id: "terraform",
  label: "Terraform or OpenTofu",
  found: false,
  path: null,
  version: null,
  required: true,
  purpose: "Builds the plan.",
  install: [{ kind: "install", note: null, command: "brew install opentofu" }],
  installUrl: "https://developer.hashicorp.com/terraform/install",
};
const answerWith = (patch: Record<string, unknown>): unknown => ({ ready: false, tools: [{ ...TOOL, ...patch }] });

test("a valid answer passes, also with fields it doesn't know", () => {
  const valid: ToolsResponse = { ready: false, tools: [TOOL] };
  expect(parse(valid)).toEqual(valid);
  expect(parse(answerWith({ extra: 1 }))).not.toBeNull();
});

test("a missing field is refused", () => {
  expect(parse({ tools: [TOOL] })).toBeNull();
  expect(parse({ ready: true })).toBeNull();
  for (const field of Object.keys(TOOL)) expect(parse(answerWith({ [field]: undefined }))).toBeNull();
});

test("a wrong type is refused", () => {
  const wrong = [{ found: "yes" }, { version: 7 }, { id: "docker" }, { id: "toString" }, { install: {} }, { install: [{ kind: "other", note: null, command: "x" }] }];
  for (const patch of wrong) expect(parse(answerWith(patch))).toBeNull();
});

test("something that isn't an object is refused", () => {
  for (const value of [null, undefined, "tools", 7, []]) expect(parse(value)).toBeNull();
});
