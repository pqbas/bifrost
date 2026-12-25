import { describe, expect, test } from "bun:test";
import {
  DIAGRAM_BASE_REVISION_HEADER,
  DIAGRAM_WRITER_HEADER,
  type DiagramChangesResponse,
  type ErrorResponse,
  type ProjectResponse,
  type PutDiagramResponse,
} from "@bifrost/shared";
import { InMemoryDiagramFeed } from "../../src/features/diagram/adapters/memory-feed.js";
import type { SavedDiagram } from "../../src/features/diagram/domain/model.js";
import { createApp } from "../../src/main.js";
import { FakeUnitOfWork } from "../fakes.js";
import { orderPipeline } from "../fixtures.js";

function setup() {
  const feed = new InMemoryDiagramFeed();
  const app = createApp(new FakeUnitOfWork(), { log: false, projectsRoot: "/projects", diagramFeed: feed });
  const send = (path: string, body: unknown, method = "POST", headers: Record<string, string> = {}) =>
    app.request(path, { method, headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  return { app, feed, send };
}

describe("live diagram editing", () => {
  test("changes are applied atomically, saved and announced with their writer", async () => {
    const { feed, send } = setup();
    const project = (await (await send("/api/projects", { name: "Shop" })).json()) as ProjectResponse;
    const events: SavedDiagram[] = [];
    feed.subscribe(project.id, (e) => events.push(e));
    const res = await send(
      `/api/projects/${project.id}/diagram/changes`,
      { changes: [{ op: "addBlock", kind: "sqs", name: "Jobs" }, { op: "addBlock", kind: "lambda", name: "Worker" }, { op: "connect", from: "Jobs", to: "Worker" }] },
      "POST",
      { [DIAGRAM_WRITER_HEADER]: "mcp" },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as DiagramChangesResponse;
    expect(body.results.map((r) => r.op)).toEqual(["addBlock", "addBlock", "connect"]);
    expect(events).toHaveLength(1);
    expect(events[0]?.writer).toBe("mcp");
    expect(events[0]?.diagram.updatedAt).toBe(body.updatedAt);

    const refused = await send(`/api/projects/${project.id}/diagram/changes`, { changes: [{ op: "connect", from: "Worker", to: "Worker" }] });
    expect(refused.status).toBe(400);
    expect(((await refused.json()) as ErrorResponse).error).toBe("Un bloque no puede conectarse consigo mismo.");
    expect(events).toHaveLength(1);
    expect((await send(`/api/projects/${project.id}/diagram/changes`, { changes: [{ op: "explode" }] })).status).toBe(400);
  });

  test("a save based on an old revision is a 409, so the canvas never overwrites changes it has not seen", async () => {
    const { send } = setup();
    const project = (await (await send("/api/projects", { name: "Shop" })).json()) as ProjectResponse;
    const path = `/api/projects/${project.id}/diagram`;
    const first = (await (await send(path, orderPipeline(), "PUT")).json()) as PutDiagramResponse;
    await send(`${path}/changes`, { changes: [{ op: "addBlock", kind: "s3", name: "Files" }] });
    const stale = await send(path, orderPipeline(), "PUT", { [DIAGRAM_BASE_REVISION_HEADER]: first.updatedAt });
    expect(stale.status).toBe(409);
    const current = (await (await send(path, undefined, "GET")).json()) as { updatedAt: string; nodes: unknown[] };
    expect(current.nodes).toHaveLength(6);
    const fresh = await send(path, orderPipeline(), "PUT", { [DIAGRAM_BASE_REVISION_HEADER]: current.updatedAt });
    expect(fresh.status).toBe(200);
    expect(((await fresh.json()) as PutDiagramResponse).updatedAt > current.updatedAt).toBe(true);
  });

  test("the events stream starts with the current diagram and then sends every save", async () => {
    const { app, send } = setup();
    const project = (await (await send("/api/projects", { name: "Shop" })).json()) as ProjectResponse;
    const controller = new AbortController();
    const res = await app.request(`/api/projects/${project.id}/diagram/events`, { signal: controller.signal });
    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    const decoder = new TextDecoder();
    let text = "";
    const until = async (needle: string) => {
      while (!text.includes(needle)) text += decoder.decode((await reader.read()).value);
    };
    await until("event: diagram");
    await send(`/api/projects/${project.id}/diagram/changes`, { changes: [{ op: "addBlock", kind: "sns", name: "Topic" }] }, "POST", { [DIAGRAM_WRITER_HEADER]: "mcp" });
    await until('"writer":"mcp"');
    expect(text).toContain('"name":"Topic"');
    controller.abort();
    await reader.cancel().catch(() => undefined);
  });
});
