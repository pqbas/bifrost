import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SystemInfoResponse, ToolsResponse } from "@bifrost/shared";
import { createApp } from "#server/main.js";
import { ServerLifecycle } from "#server/features/system/services/lifecycle.js";
import { FakeUnitOfWork } from "#tests/fakes.js";

const stops: boolean[] = [];
let dir = "";
let app: ReturnType<typeof createApp>;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "bifrost-web-"));
  await writeFile(join(dir, "index.html"), "<!doctype html><title>Bifrost</title>");
  await writeFile(join(dir, "app.js"), "console.log(1)");
  app = createApp(new FakeUnitOfWork(), {
    log: false,
    web: { "/index.html": join(dir, "index.html"), "/assets/app.js": join(dir, "app.js") },
    system: {
      packaged: true,
      bins: { terraform: "terraform", aws: "aws", gcloud: "gcloud", gh: "gh" },
      probe: { find: async (command) => (command === "aws" ? { path: "/opt/homebrew/bin/aws", version: "aws-cli/2" } : null) },
      busy: () => false,
      lifecycle: new ServerLifecycle({ busy: () => false, stop: (restart) => stops.push(restart) }),
    },
  });
});
afterAll(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

describe("packaged server", () => {
  test("serves the frontend, with index.html for client routes and immutable hashed assets", async () => {
    const page = await app.request("/projects/abc");
    expect(await page.text()).toContain("<title>Bifrost</title>");
    expect(page.headers.get("cache-control")).toBe("no-cache");
    const asset = await app.request("/assets/app.js");
    expect(asset.headers.get("cache-control")).toContain("immutable");
    expect((await app.request("/missing.png")).status).toBe(404);
    expect((await app.request("/api/nope")).status).toBe(404);
  });

  test("reports which tools are missing", async () => {
    const body = (await (await app.request("/api/system/tools")).json()) as ToolsResponse;
    expect(body.ready).toBe(false);
    expect(body.tools.map((t) => [t.id, t.found])).toEqual([["terraform", false], ["aws", true], ["gcloud", false], ["gh", false]]);
  });

  test("offers and requires only the CLIs of the clouds asked for, in a fixed order", async () => {
    const rows = async (clouds: string) => {
      const body = (await (await app.request(`/api/system/tools?clouds=${clouds}`)).json()) as ToolsResponse;
      return body.tools.map((t) => [t.id, t.required]);
    };
    expect(await rows("aws")).toEqual([["terraform", true], ["aws", true], ["gh", false]]);
    expect(await rows("gcp,aws,gcp")).toEqual([["terraform", true], ["aws", true], ["gcloud", true], ["gh", false]]);
  });

  test("refuses project with clouds, and a wrong list of clouds", async () => {
    const refusal = async (query: string) => {
      const res = await app.request(`/api/system/tools?${query}`);
      return [res.status, ((await res.json()) as { error: string }).error];
    };
    for (const query of ["project=nope&clouds=aws", "project=&clouds="]) expect(await refusal(query)).toEqual([400, "use either project or clouds, not both"]);
    for (const list of ["", "aws,", "azure", "aws,%20gcp"]) expect(await refusal(`clouds=${list}`)).toEqual([400, "clouds must be a comma-separated list of aws and gcp"]);
  });

  test("drains only with the control header", async () => {
    expect((await app.request("/api/system/drain", { method: "POST", body: "{}" })).status).toBe(400);
    const res = await app.request("/api/system/drain", { method: "POST", headers: { "x-bifrost-control": "1" }, body: JSON.stringify({ restart: true }) });
    expect(res.status).toBe(202);
    expect(stops).toEqual([true]);
    const info = (await (await app.request("/api/system")).json()) as SystemInfoResponse;
    expect(info).toMatchObject({ packaged: true, draining: true, busy: false });
  });
});
