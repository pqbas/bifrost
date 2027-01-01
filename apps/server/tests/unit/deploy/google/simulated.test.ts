import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { SimulatedCloud } from "../../../../src/features/deploy/adapters/simulated-cloud.js";
import { SimulatedGoogle, type GcloudState } from "../../../../src/features/deploy/google/adapters/simulated.js";

const LISTED = "listed-project-with-30-letters";
const region = "us-central1";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(import.meta.dir, ".tmp-simulated-"));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

async function googleWith(content: string, state: GcloudState = "ready"): Promise<SimulatedGoogle> {
  const file = join(dir, "cloud.json");
  await writeFile(file, content);
  return new SimulatedGoogle({ state, cloud: new SimulatedCloud(file) });
}

const billingOf = (google: SimulatedGoogle, project: string) => google.billing(project, new AbortController().signal);
const withListed = JSON.stringify({ billing: { [LISTED]: "missing", "sandbox-project": "active" } });

test("a project listed in billing exists after the fixed ones, without repeating them", async () => {
  expect(LISTED).toHaveLength(30);
  const google = await googleWith(withListed);
  expect((await google.projects()).projects).toEqual([
    { id: "sandbox-project", name: "Sandbox project" },
    { id: "simulated-project", name: "Simulated project" },
    { id: LISTED, name: LISTED },
  ]);
  expect((await google.identity({ project: LISTED, region })).project).toBe(LISTED);
  expect(await billingOf(google, LISTED)).toBe("missing");
});

test("a project that is not listed is inaccessible and its billing is unchecked", async () => {
  const google = await googleWith(withListed);
  await expect(google.identity({ project: "other-project", region })).rejects.toMatchObject({ code: "gcp_project_inaccessible" });
  expect(await billingOf(google, "other-project")).toBe("unchecked");
});

test("an account without access sees no project, not even a listed one", async () => {
  const google = await googleWith(withListed, "no-access");
  expect((await google.projects()).projects).toEqual([]);
  await expect(google.identity({ project: LISTED, region })).rejects.toMatchObject({ code: "gcp_project_inaccessible" });
  expect(await billingOf(google, LISTED)).toBe("unchecked");
});

test("an invalid cloud file keeps the fixed projects and leaves their billing unchecked", async () => {
  const google = await googleWith("{ not json");
  expect((await google.projects()).projects.map((p) => p.id)).toEqual(["sandbox-project", "simulated-project"]);
  expect((await google.identity({ project: "sandbox-project", region })).project).toBe("sandbox-project");
  expect(await billingOf(google, "sandbox-project")).toBe("unchecked");
});
