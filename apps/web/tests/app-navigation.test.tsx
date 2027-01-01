import { describe, expect, test } from "bun:test";
import { API, emptyDiagram } from "@bifrost/shared";
import type { FakeProject } from "./fake-api";
import { mountApp, type MountedApp } from "./mount-app";
import { watchConsole } from "./watch-console";

interface WalkProject extends FakeProject {
  blockName: string;
}

function walkProject(id: string, name: string, blockName: string): WalkProject {
  const diagram = { ...emptyDiagram(name), nodes: [{ id: `${id}-block`, kind: "lambda" as const, name: blockName, position: { x: 0, y: 0 } }] };
  return { id, name, blockName, diagram };
}

const ORDERS = walkProject("894fbe5d-bcb4-4c78-a74a-0631fb23fb7f", "Orders shop", "take-order");
const BILLING = walkProject("2c1d7a90-53de-4f0b-9b1e-6d0f3a7c8e42", "Billing reports", "send-invoice");

async function walk(app: MountedApp, assertClean: () => void): Promise<void> {
  const { container } = app;
  const find = (selector: string): HTMLElement | null => container.querySelector<HTMLElement>(selector);
  const textOf = (selector: string): string => find(selector)?.textContent ?? "";
  const click = (selector: string) => (): void => {
    const target = find(selector);
    if (!target) throw new Error(`Nothing to click at ${selector}`);
    target.click();
  };

  async function step(what: string, action: () => void, isReady: () => boolean, screen: string): Promise<void> {
    await app.perform(action);
    await app.waitFor(isReady, what);
    // Before the screens, so a duplicate key fails with React's own warning.
    assertClean();
    expect([...container.querySelectorAll(":scope > .app")].map((c) => c.className)).toEqual([screen]);
  }

  const homeIsReady = (): boolean => container.querySelectorAll('[data-testid="project-card"]').length === 2;
  const expectProject = ({ id, name }: WalkProject): void => {
    expect(location.pathname).toBe(`/projects/${id}`);
    expect(container.textContent).toContain(name);
    expect(container.textContent).not.toContain("Loading project");
  };
  const openProject = async ({ id, name, blockName }: WalkProject): Promise<void> => {
    await step(`the diagram of ${name}`, click(`a.project-open[href="/projects/${id}"]`), () => textOf(".canvas").includes(blockName), "app project");
  };

  await step("the projects list", () => {}, homeIsReady, "app home");

  await openProject(ORDERS);
  expectProject(ORDERS);

  const panelIsReady = (): boolean => ["us-east-1", "No runs yet"].every((text) => textOf('[data-testid="deploy-panel"]').includes(text));
  await step("the deploy panel", click('[data-testid="deploy-toggle"]'), panelIsReady, "app project");
  expectProject(ORDERS);

  await step("the projects list again", click('[data-testid="back-home"]'), homeIsReady, "app home");
  expect(location.pathname).toBe("/");

  await openProject(BILLING);
  expectProject(BILLING);
  expect(document.title).toContain(BILLING.name);
  expect(document.body.textContent).not.toContain(ORDERS.name);
  expect(document.body.textContent).not.toContain(ORDERS.blockName);

  // The app's last request goes out a moment after loading; waiting keeps its errors inside the walk.
  await app.waitFor(() => app.requests.includes(`POST ${API.terraform(BILLING.id)}`), `the Terraform of ${BILLING.name}`);
  assertClean();
}

describe("App navigation", () => {
  test("walking between projects leaves one loaded screen and a clean console", async () => {
    const { assertClean, stop } = watchConsole();
    // A console message explains a failure better than the step that broke because of it.
    const quoteConsoleFirst = (error: unknown): never => {
      assertClean();
      throw error;
    };
    try {
      const app = await mountApp({ path: "/", projects: [ORDERS, BILLING] }).catch(quoteConsoleFirst);
      try {
        await walk(app, assertClean).catch(quoteConsoleFirst);
      } finally {
        await app.unmount();
      }
    } finally {
      stop();
    }
    assertClean();
  });
});
