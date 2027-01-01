import { expect, test } from "bun:test";
import type { Diagram } from "@bifrost/shared";
import type { Repositories } from "#server/shared/uow.js";
import { InMemoryDiagramFeed } from "#server/features/diagram/adapters/memory-feed.js";
import { LiveDiagram } from "#server/features/diagram/services/live-diagram.js";
import { FakeUnitOfWork, project } from "#tests/fakes.js";
import { emptyWorkspace } from "#tests/fixtures.js";

const revision = (n: number): string => new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString();
const at = (n: number): Diagram => ({ ...emptyWorkspace(), updatedAt: revision(n) });

class CountingFeed extends InMemoryDiagramFeed {
  open = 0;
  override subscribe(...args: Parameters<InMemoryDiagramFeed["subscribe"]>) {
    const unsubscribe = super.subscribe(...args);
    this.open++;
    return () => (this.open--, unsubscribe());
  }
}

/** `duringRead` runs around the read made on connection. */
async function setup({ stored = at(1), duringRead }: { stored?: Diagram; duringRead?: (save: SaveTools, read: () => Promise<unknown>) => Promise<void> } = {}) {
  const uow = new FakeUnitOfWork();
  const feed = new CountingFeed();
  const store = (n: number) => uow.diagrams.update("p1", at(n));
  const publish = (n: number, writer: string | null = "mcp") => feed.publish({ projectId: "p1", diagram: at(n), writer });
  await uow.run((tx) => tx.projects.add(project("p1", "Shop")));
  await uow.diagrams.update("p1", stored);
  const connecting = {
    async run<T>(work: (tx: Repositories) => Promise<T>): Promise<T> {
      let reading: Promise<T> | undefined;
      const read = () => (reading ??= uow.run(work));
      await duringRead?.({ store, publish }, read);
      return read();
    },
  };
  let wakes = 0;
  const live = await LiveDiagram.connect(connecting, feed, "p1");
  live.onSave(() => wakes++);
  const next = async () => {
    const event = live.next();
    return event && [event.diagram.updatedAt, event.writer];
  };
  return { live, feed, next, publish, wakes: () => wakes };
}

interface SaveTools {
  store(n: number): Promise<void>;
  publish(n: number): void;
}

test("a save that the first read already includes arrives once", async () => {
  const { next } = await setup({
    duringRead: async ({ store, publish }) => {
      await store(2);
      publish(2);
    },
  });
  expect(await next()).toEqual([revision(2), null]);
  expect(await next()).toBeNull();
});

test("a save announced while the read returns the old diagram is the first event", async () => {
  const { next } = await setup({
    duringRead: async ({ store, publish }, read) => {
      await read();
      await store(2);
      publish(2);
    },
  });
  expect(await next()).toEqual([revision(2), "mcp"]);
  expect(await next()).toBeNull();
});

test("a failing read rejects with its error and leaves no subscription", async () => {
  const feed = new CountingFeed();
  const failure = new Error("disk");
  await expect(LiveDiagram.connect({ run: () => Promise.reject(failure) }, feed, "p1")).rejects.toBe(failure);
  expect(feed.open).toBe(0);
});

test.each(["not a date", "2026-01-01T05:00:01.000+05:00"])("a stored revision %p does not block later saves", async (updatedAt) => {
  const { next, publish } = await setup({ stored: { ...at(1), updatedAt } });
  expect(await next()).toEqual([updatedAt, null]);
  publish(2);
  expect(await next()).toEqual([revision(2), "mcp"]);
});

test("a save newer than the first read replaces it", async () => {
  const { next, publish } = await setup();
  publish(2);
  expect(await next()).toEqual([revision(2), "mcp"]);
  expect(await next()).toBeNull();
});

test("many unread saves leave only the newest pending", async () => {
  const { next, publish } = await setup();
  await next();
  for (let n = 2; n <= 31; n++) publish(n);
  expect(await next()).toEqual([revision(31), "mcp"]);
  expect(await next()).toBeNull();
});

test("an older revision that arrives late is skipped, and nothing arrives after closing", async () => {
  const { live, feed, next, publish, wakes } = await setup();
  await next();
  publish(4);
  publish(3);
  expect(await next()).toEqual([revision(4), "mcp"]);
  publish(2);
  expect(await next()).toBeNull();
  expect(wakes()).toBe(1);
  live.close();
  expect(feed.open).toBe(0);
  publish(5);
  expect(await next()).toBeNull();
});
