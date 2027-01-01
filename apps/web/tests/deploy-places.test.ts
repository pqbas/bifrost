import { describe, expect, test } from "bun:test";
import { deploymentPlace, runPlace, targetPlace } from "../src/deploy/places";
import { cloudTitle } from "../src/projects/cloud";
import { run } from "./helpers";

const gcp = { project: "shop-dev", region: "us-central1" };
const settings = { profile: "default", region: "us-east-1", reviewPlan: false, gcp };

describe("where things are deployed", () => {
  test("only the clouds of the run are named", () => {
    expect(targetPlace({ settings, targets: { deploy: ["aws"], destroy: [] } })).toBe("default · us-east-1");
    expect(targetPlace({ settings, targets: { deploy: ["aws", "gcp"], destroy: [] } })).toBe("default · us-east-1 · shop-dev · us-central1");
    expect(targetPlace({ settings: { ...settings, gcp: null }, targets: { deploy: ["gcp"], destroy: [] } })).toBe("Google Cloud");
    const google = { account: "", region: "", profile: "", gcp: { account: "ana@example.com", ...gcp } };
    expect(runPlace(run({ ...google, clouds: ["gcp"] }))).toBe("shop-dev · us-central1");
    expect(deploymentPlace({ ...google, updatedAt: "", resources: [], outputs: [] })).toBe("shop-dev · us-central1");
  });

  test("a project says which cloud holds its resources", () => {
    const cloud = { resources: 2, account: null, region: null, gcp, busy: false };
    expect(cloudTitle(cloud)).toBe("2 resources deployed in Google Cloud (project shop-dev · us-central1)");
    expect(cloudTitle({ ...cloud, account: "1", region: "us-east-1" })).toStartWith("2 resources deployed in AWS and Google Cloud (");
  });
});
