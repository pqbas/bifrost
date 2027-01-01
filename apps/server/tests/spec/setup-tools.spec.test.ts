import { describe, expect, test } from "bun:test";
import type { ToolsResponse } from "@bifrost/shared";
import { createApp } from "#server/main.js";
import { ServerLifecycle } from "#server/features/system/services/lifecycle.js";
import { FakeUnitOfWork } from "#tests/fakes.js";

const app = createApp(new FakeUnitOfWork(), {
  log: false,
  system: {
    packaged: true,
    bins: { terraform: "terraform", aws: "aws", gcloud: "gcloud", gh: "gh" },
    probe: { find: async (command) => (command === "gh" ? null : { path: `/opt/homebrew/bin/${command}`, version: "1.0.0" }) },
    busy: () => false,
    lifecycle: new ServerLifecycle({ busy: () => false, stop: () => {} }),
  },
});

describe("setup guide: GET /api/system/tools?clouds=", () => {
  test("clouds=aws returns exactly terraform, aws, gh (no gcloud), aws required, gh optional, ready true, with install steps and page", async () => {
    const res = await app.request("/api/system/tools?clouds=aws");
    const body = (await res.json()) as ToolsResponse;
    expect({
      status: res.status,
      ready: body.ready,
      tools: body.tools.map((t) => [t.id, t.required]),
      terraformInstall: body.tools[0]?.install as unknown,
      terraformUrl: body.tools[0]?.installUrl,
    }).toEqual({
      status: 200,
      ready: true,
      tools: [["terraform", true], ["aws", true], ["gh", false]],
      terraformInstall: [
        { kind: "install", note: null, command: "brew tap hashicorp/tap && brew install hashicorp/tap/terraform" },
        { kind: "install", note: "Or, with OpenTofu", command: "brew install opentofu" },
      ],
      terraformUrl: "https://developer.hashicorp.com/terraform/install",
    });
  });

  test("an unknown cloud (clouds=aws,azure) answers 400 'clouds must be a comma-separated list of aws and gcp'", async () => {
    const res = await app.request("/api/system/tools?clouds=aws,azure");
    const body = (await res.json()) as { error?: string };
    expect({ status: res.status, error: body.error }).toEqual({ status: 400, error: "clouds must be a comma-separated list of aws and gcp" });
  });
});
