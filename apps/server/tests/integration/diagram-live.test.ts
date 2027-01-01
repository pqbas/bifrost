import { describe, expect, test } from "bun:test";
import {
  DIAGRAM_BASE_REVISION_HEADER,
  DIAGRAM_WRITER_HEADER,
  type DiagramChangesResponse,
  type DiagramEventData,
  type ErrorResponse,
  type ProjectResponse,
  type PutDiagramResponse,
} from "@bifrost/shared";
import { InMemoryDiagramFeed } from "#server/features/diagram/adapters/memory-feed.js";
import type { SavedDiagram } from "#server/features/diagram/domain/model.js";
import { createApp } from "#server/main.js";
import type { Repositories } from "#server/shared/uow.js";
import { FakeUnitOfWork } from "../fakes.js";
import { orderPipeline } from "../fixtures.js";

/** Holds the result of the next read, which is already the old diagram when a save lands. */
class HeldUnitOfWork extends FakeUnitOfWork {
  private hold: { reached: () => void; released: Promise<void> } | null = null;

  holdNextRead(): { reached: Promise<void>; release: () => void } {
    const reached = Promise.withResolvers<void>();
    const released = Promise.withResolvers<void>();
    this.hold = { reached: reached.resolve, released: released.promise };
    return { reached: reached.promise, release: released.resolve };
  }

  override async run<T>(work: (tx: Repositories) => Promise<T>): Promise<T> {
    const hold = this.hold;
    this.hold = null;
    const result = await super.run(work);
    hold?.reached();
    await hold?.released;
    return result;
  }
}

function setup(uow = new FakeUnitOfWork()) {
  const feed = new InMemoryDiagramFeed();
  const app = createApp(uow, { log: false, projectsRoot: "/projects", diagramFeed: feed });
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
    expect(((await refused.json()) as ErrorResponse).error).toBe("A block can't connect to itself.");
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

  async function connectClient() {
    const { app, send } = setup();
    const project = (await (await send("/api/projects", { name: "Shop" })).json()) as ProjectResponse;
    const controller = new AbortController();
    const res = await app.request(`/api/projects/${project.id}/diagram/events`, { signal: controller.signal });
    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    const decoder = new TextDecoder();
    const read = async (): Promise<DiagramEventData> => {
      const text = decoder.decode((await reader.read()).value);
      expect(text).toStartWith("event: diagram\ndata: ");
      return JSON.parse(text.slice(text.indexOf("data: ") + 6)) as DiagramEventData;
    };
    const addBlock = (name: string) => send(`/api/projects/${project.id}/diagram/changes`, { changes: [{ op: "addBlock", kind: "sqs", name }] });
    return { read, addBlock, reader, leave: () => controller.abort() };
  }

  test("a save between the events response and the first read is in the first diagram", async () => {
    const { read, addBlock, leave } = await connectClient();
    await addBlock("Late");
    expect((await read()).diagram.nodes).toHaveLength(1);
    leave();
  });

  const diagramIn = (text: string) => JSON.parse(text.slice(text.indexOf("data: ") + 6)) as DiagramEventData;
  const namesIn = (event: DiagramEventData) => event.diagram.nodes.map((node) => node.name);

  async function saveDuringRead(request: (app: ReturnType<typeof setup>["app"], path: string, signal: AbortSignal) => Promise<Response>) {
    const uow = new HeldUnitOfWork();
    const { app, send } = setup(uow);
    const project = (await (await send("/api/projects", { name: "Shop" })).json()) as ProjectResponse;
    const controller = new AbortController();
    const held = uow.holdNextRead();
    const connecting = request(app, `/api/projects/${project.id}/diagram/events`, controller.signal);
    await held.reached;
    expect((await send(`/api/projects/${project.id}/diagram/changes`, { changes: [{ op: "addBlock", kind: "sqs", name: "Late" }] })).status).toBe(200);
    held.release();
    const reader = ((await connecting).body as ReadableStream<Uint8Array>).getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    controller.abort();
    await reader.cancel().catch(() => undefined);
    return namesIn(diagramIn(first));
  }

  test("a save while the connection reads the old diagram is the first diagram", async () => {
    expect(await saveDuringRead(async (app, path, signal) => app.request(path, { signal }))).toEqual(["Late"]);
  });

  test("a save while the connection reads the old diagram is the first diagram over HTTP", async () => {
    let server: ReturnType<typeof Bun.serve> | undefined;
    try {
      const names = await saveDuringRead((app, path, signal) => {
        server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: app.fetch });
        return fetch(new URL(path, server.url), { signal });
      });
      expect(names).toEqual(["Late"]);
    } finally {
      await server?.stop(true);
    }
  });

  test("a save after the first diagram arrives next", async () => {
    const { read, addBlock, leave } = await connectClient();
    expect(namesIn(await read())).toEqual([]);
    await addBlock("Late");
    expect(namesIn(await read())).toEqual(["Late"]);
    leave();
  });

  test("the events of a missing project answer 404 as JSON", async () => {
    const res = await setup().app.request("/api/projects/missing/diagram/events");
    expect(res.status).toBe(404);
    expect(((await res.json()) as ErrorResponse).error).toBeString();
  });

  test("30 saves that the client did not read arrive as one diagram", async () => {
    const { read, addBlock, reader, leave } = await connectClient();
    const waiting = read();
    for (let n = 1; n <= 30; n++) expect((await addBlock(`Queue ${n}`)).status).toBe(200);
    await waiting;
    expect((await read()).diagram.nodes).toHaveLength(30);
    const extra = reader.read();
    await Bun.sleep(20);
    leave();
    expect((await extra).done).toBe(true);
  });
});
