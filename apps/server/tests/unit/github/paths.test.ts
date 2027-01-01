import { describe, expect, test } from "bun:test";
import { classifyChanges, inPublishedScope, isRegenerated } from "../../../src/features/github/domain/paths.js";
import type { CodeSnapshot } from "../../../src/features/handoff/domain/model.js";

const snapshot: CodeSnapshot = {
  projectFolder: "/p",
  codeFolder: "/p/code",
  manifest: { version: 1, blocks: { w: { slug: "worker", kind: "lambda", starter: { "index.mjs": "h1", "event.json": "h2" } } } },
  folders: { worker: { "index.mjs": "h1", "event.json": "edited" } },
  target: { region: null, account: null },
};

describe("github paths", () => {
  test("only code, docs, Terraform, README and .gitignore are published", () => {
    expect(["HANDOFF.md", "README.md", ".gitignore", "code/worker/index.mjs", "terraform/main.tf"].every(inPublishedScope)).toBe(true);
    expect(["deploy/terraform.tfstate", "project.json", "diagram.json", "notes.txt"].some(inPublishedScope)).toBe(false);
  });

  test("docs, manifest and Terraform are regenerated, engineer code is not", () => {
    expect(["HANDOFF.md", "code/worker/HANDOFF.md", "code/.bifrost-code.json", "terraform/main.tf"].every(isRegenerated)).toBe(true);
    expect(isRegenerated("code/worker/index.mjs")).toBe(false);
  });

  test("pristine starters and deletions count as Bifrost changes, edited code does not", () => {
    const changes = [
      { path: "HANDOFF.md", deleted: false },
      { path: "code/worker/index.mjs", deleted: false },
      { path: "code/worker/event.json", deleted: false },
      { path: "code/old/index.mjs", deleted: true },
      { path: "scratch.txt", deleted: false },
    ];
    expect(classifyChanges(changes, snapshot)).toEqual({
      bifrost: ["HANDOFF.md", "code/worker/index.mjs", "code/old/index.mjs"],
      other: ["code/worker/event.json"],
    });
  });
});
