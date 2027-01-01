import { describe, expect, test } from "bun:test";
import { ago, count } from "../src/github/format";
import { decoratePlaceholders, PLACEHOLDER_CLASS } from "../src/handoff/marks";
import { cloudTitle, isDeployed, resourcesText, whereText } from "../src/projects/cloud";
import { block, zone } from "./helpers";

describe("GitHub panel formatting", () => {
  const now = Date.parse("2026-12-10T12:00:00.000Z");
  const before = (seconds: number): string => new Date(now - seconds * 1000).toISOString();

  test("relative times", () => {
    expect(ago(null, now)).toBe("never");
    expect(ago(before(10), now)).toBe("just now");
    expect(ago(before(-60), now)).toBe("just now");
    expect(ago(before(5 * 60), now)).toBe("5 min ago");
    expect(ago(before(3 * 3600), now)).toBe("3 h ago");
    expect(ago(before(30 * 3600), now)).toBe("yesterday");
    expect(ago(before(4 * 86400), now)).toBe("4 days ago");
  });

  test("counts pick singular or plural", () => {
    expect(count(1, "commit", "commits")).toBe("1 commit");
    expect(count(0, "commit", "commits")).toBe("0 commits");
  });
});

describe("project cloud summary", () => {
  test("describes deployed resources and where they live", () => {
    const cloud = { resources: 1, account: "1234", region: "us-east-1", gcp: null, busy: false };
    expect(isDeployed(cloud)).toBe(true);
    expect(isDeployed({ ...cloud, resources: 0 })).toBe(false);
    expect(resourcesText(2)).toBe("2 resources");
    expect(whereText(cloud)).toBe("account 1234 · us-east-1");
    expect(whereText({ ...cloud, account: null, region: null })).toBe("");
    expect(cloudTitle(cloud)).toBe("1 resource deployed in AWS (account 1234 · us-east-1)");
    expect(cloudTitle({ ...cloud, resources: 3, account: null, region: null })).toBe("3 resources deployed in AWS");
    const gcp = { project: "my-project", region: "us-central1" };
    expect(cloudTitle({ ...cloud, account: null, region: null, gcp })).toBe("1 resource deployed in Google Cloud (project my-project · us-central1)");
    expect(cloudTitle({ ...cloud, resources: 4, gcp })).toBe(
      "4 resources deployed in AWS and Google Cloud (account 1234 · us-east-1 · project my-project · us-central1)",
    );
    expect(cloudTitle({ ...cloud, busy: true })).toBe("A deploy is in progress");
  });
});

describe("starter code marks", () => {
  test("only listed blocks get the placeholder class, kept beside their own classes", () => {
    const nodes = [block("a", "lambda", { className: "selected" }), block("b", "ec2"), zone("a-zone")];
    const marked = decoratePlaceholders(nodes, new Set(["a", "a-zone"]));
    expect(marked.map((n) => n.className)).toEqual([`selected ${PLACEHOLDER_CLASS}`, undefined, undefined]);
    expect(decoratePlaceholders(nodes, new Set())).toBe(nodes);
  });
});
