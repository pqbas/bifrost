import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { NOT_DEPLOYED_STACK, NOTHING_MISSING, UNKNOWN_MISSING, type MissingResource, type ProjectStack, type ProjectSummaryResponse } from "@bifrost/shared";
import type { ReactElement } from "react";
import type { Root } from "react-dom/client";

const queue: MissingResource = { address: "aws_sqs_queue.orders", type: "aws_sqs_queue", action: "create", blocks: [{ nodeId: "n1", name: "orders" }, { nodeId: "n2", name: "worker" }] };
const partial: ProjectStack = { state: "partially_deployed", resources: 5, run: { id: "r1", kind: "deploy", status: "failed" }, missing: { ...NOTHING_MISSING, resources: [queue] } };
const running: ProjectStack = { ...partial, state: "in_progress", run: { id: "r2", kind: "destroy", status: "running" }, missing: NOTHING_MISSING };
const deployed: ProjectStack = { ...partial, state: "deployed", missing: NOTHING_MISSING };

const projectWith = (stack: ProjectStack, lastRun: ProjectSummaryResponse["lastRun"] = null): ProjectSummaryResponse => ({
  id: "p1",
  name: "Shop",
  folder: "/shop",
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
  editedAt: "2026-12-01T10:00:00.000Z",
  blocks: 1,
  connections: 0,
  cloud: { resources: stack.resources, account: null, region: null, gcp: null, busy: false },
  lastRun,
  repo: null,
  sync: { state: null, checking: false, checkedAt: null, clouds: [] },
  stack,
});

let root: Root | null = null;

beforeAll(() => {
  GlobalRegistrator.register({ url: "http://127.0.0.1:47210/" });
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(async () => {
  const { act } = await import("react");
  await act(async () => root?.unmount());
  root = null;
  document.body.replaceChildren();
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

async function render(element: ReactElement): Promise<void> {
  const { act } = await import("react");
  if (!root) {
    const { createRoot } = await import("react-dom/client");
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  }
  await act(async () => root?.render(element));
}

async function renderRow(project: ProjectSummaryResponse): Promise<void> {
  const { ProjectRow } = await import("../src/projects/ProjectRow");
  await render(<ProjectRow project={project} onRenamed={() => undefined} onDelete={() => undefined} />);
}

const find = (testId: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);

async function click(testId: string): Promise<void> {
  const { act } = await import("react");
  await act(async () => find(testId)?.click());
}

describe("texts", () => {
  test("each state has its own text, and only the status bar counts the resources", async () => {
    const { stackText, stackTextWithCount } = await import("../src/deploy/ProjectState");
    expect(stackText(deployed)).toBe("Deployed");
    expect(stackTextWithCount(deployed)).toBe("Deployed · 5 resources");
    expect(stackTextWithCount({ ...deployed, resources: 1 })).toBe("Deployed · 1 resource");
    expect(stackTextWithCount(partial)).toBe("Partially deployed · 1 resource missing");
    expect(stackText({ ...partial, missing: UNKNOWN_MISSING })).toBe("Partially deployed · missing items unknown");
    expect(stackText({ ...partial, missing: { ...NOTHING_MISSING, steps: ["outputs", "keys"] } })).toBe("Partially deployed · Read outputs, Store API keys not finished");
    expect(stackText(running)).toBe("Destroying…");
    expect(stackText(NOT_DEPLOYED_STACK)).toBe("Not deployed");
  });
});

describe("a project of the list", () => {
  test("a complete project keeps its state next to the failure of its last run", async () => {
    await renderRow(projectWith(deployed, { kind: "deploy", status: "failed", at: "2026-12-01T10:00:00.000Z" }));
    expect(find("project-stack")?.textContent).toBe("Deployed");
    expect(find("project-stack")?.dataset).toMatchObject({ stackState: "deployed", tone: "ok" });
    expect(find("project-last-run")?.textContent).toBe("Last deploy failed");
    expect(find("project-last-run")?.dataset.tone).toBe("danger");
    expect(find("project-missing")).toBeNull();
  });

  test("the detail opens without leaving the list and closes with the button and with Escape", async () => {
    const { act } = await import("react");
    await renderRow(projectWith(partial));
    expect(find("project-stack")?.dataset.tone).toBe("warn");
    expect(find("project-missing")?.textContent).toBe("See what is missing");
    expect(find("project-missing")?.getAttribute("aria-expanded")).toBe("false");
    await click("project-missing");
    expect(find("project-missing")?.getAttribute("aria-expanded")).toBe("true");
    expect(find("missing-detail")?.textContent).toContain("The last deploy that touched the cloud failed before finishing.");
    expect(find("missing-item")?.textContent).toBe("aws_sqs_queue.orders (orders, worker): not created");
    expect(find("missing-item")?.dataset.address).toBe("aws_sqs_queue.orders");
    await click("missing-item");
    expect(location.pathname).toBe("/");
    await act(async () => document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(find("missing-detail")).toBeNull();
    await click("project-missing");
    await click("project-missing");
    expect(find("missing-detail")).toBeNull();
  });

  test("an open detail follows the newest state and comes back closed after a run", async () => {
    await renderRow(projectWith(partial));
    await click("project-missing");
    await renderRow(projectWith({ ...partial, missing: { ...NOTHING_MISSING, steps: ["keys"] } }));
    expect(find("missing-item")?.textContent).toBe("Store API keys: not finished");
    expect(find("missing-item")?.dataset.step).toBe("keys");
    await renderRow(projectWith(running));
    expect(find("project-missing")).toBeNull();
    expect(find("missing-detail")).toBeNull();
    await renderRow(projectWith(partial));
    expect(find("project-missing")).not.toBeNull();
    expect(find("missing-detail")).toBeNull();
  });
});
