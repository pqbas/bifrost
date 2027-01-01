import { describe, expect, test } from "bun:test";
import type { Diagram, DiagramNode } from "@bifrost/shared";
import type { KeptChange, KeptChanges } from "../src/diagram/kept-change";
import { DiagramSync, type SaveOutcome, type SaveStatus } from "../src/diagram/sync";

const node = (id: string, x = 0, name?: string): DiagramNode => ({ id, kind: "lambda", position: { x, y: 0 }, ...(name ? { name } : {}) });
const diagram = (nodes: DiagramNode[], updatedAt: string): Diagram => ({ version: 1, name: "D", nodes, edges: [], zones: [], updatedAt });
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

function harness(initial: Diagram) {
  let server = initial;
  let revision = 0;
  const saves: { diagram: Diagram; base: string | null }[] = [];
  const remotes: Diagram[] = [];
  const statuses: SaveStatus[] = [];
  const api = {
    load: async () => server,
    save: async (d: Diagram, base: string | null): Promise<SaveOutcome> => {
      saves.push({ diagram: d, base });
      if (base !== server.updatedAt) return { status: "conflict" };
      server = { ...d, updatedAt: `2027-01-01T00:00:0${++revision}.000Z` };
      return { status: "saved", updatedAt: server.updatedAt ?? "" };
    },
  };
  const sync = new DiagramSync(api, { onRemote: (d) => remotes.push(d), onStatus: (s) => statuses.push(s), onLoadError: () => undefined }, 0);
  return { sync, saves, remotes, statuses, server: () => server, setServer: (d: Diagram) => (server = d) };
}

describe("diagram sync", () => {
  test("saves local edits against the last known revision", async () => {
    const h = harness(diagram([node("a")], "2026-12-01T00:00:00.000Z"));
    await h.sync.start();
    h.sync.setLocal(diagram([node("a", 50)], ""));
    await tick();
    expect(h.saves[0]?.base).toBe("2026-12-01T00:00:00.000Z");
    expect(h.server().nodes[0]?.position.x).toBe(50);
  });

  test("a remote change while the canvas is idle replaces the local diagram without saving it back", async () => {
    const h = harness(diagram([node("a")], "2026-12-01T00:00:00.000Z"));
    await h.sync.start();
    h.sync.receive(diagram([node("a"), node("b", 240)], "2026-12-02T00:00:00.000Z"));
    await tick();
    expect(h.remotes.at(-1)?.nodes.map((n) => n.id)).toEqual(["a", "b"]);
    expect(h.saves).toHaveLength(0);
  });

  test("pending canvas edits survive a remote change and are saved on top of it", async () => {
    const h = harness(diagram([node("a")], "2026-12-01T00:00:00.000Z"));
    await h.sync.start();
    h.sync.setLocal(diagram([node("a", 99)], ""));
    const remote = diagram([node("a", 0, "Orders"), node("b", 240)], "2026-12-02T00:00:00.000Z");
    h.setServer(remote);
    h.sync.receive(remote);
    await tick();
    const saved = h.server();
    expect(saved.nodes.map((n) => n.id)).toEqual(["a", "b"]);
    expect(saved.nodes[0]).toMatchObject({ name: "Orders", position: { x: 99, y: 0 } });
  });

  test("a stale save gets a conflict, merges the server diagram and retries", async () => {
    const h = harness(diagram([node("a")], "2026-12-01T00:00:00.000Z"));
    await h.sync.start();
    h.setServer(diagram([node("a"), node("mcp", 240)], "2026-12-03T00:00:00.000Z"));
    h.sync.setLocal(diagram([node("a"), node("mine", 480)], ""));
    await tick(20);
    expect(h.saves[0]?.base).toBe("2026-12-01T00:00:00.000Z");
    expect(h.server().nodes.map((n) => n.id)).toEqual(["a", "mcp", "mine"]);
  });

  test("ignores remote diagrams older than what it already has", async () => {
    const h = harness(diagram([node("a")], "2026-12-05T00:00:00.000Z"));
    await h.sync.start();
    h.sync.receive(diagram([], "2026-12-01T00:00:00.000Z"));
    expect(h.remotes).toHaveLength(1);
  });
});

const T0 = "2026-12-01T00:00:00.000Z";
const T1 = "2026-12-02T00:00:00.000Z";

function memoryKept(initial: KeptChange | null) {
  let copy = initial;
  let ids = 0;
  const kept: KeptChanges = {
    read: () => copy,
    write: (base, local) => {
      copy = { id: `copy-${++ids}`, base, local };
      return copy.id;
    },
    remove: (id) => {
      if (id === undefined || copy?.id === id) copy = null;
    },
  };
  return { kept, copy: () => copy };
}

function leaveHarness(initial: Diagram, stored: KeptChange | null = null) {
  let server = initial;
  let revision = 0;
  let failures = 0;
  let gate: Promise<void> | null = null;
  const saves: Diagram[] = [];
  const remotes: Diagram[] = [];
  const pending: boolean[] = [];
  const statuses: SaveStatus[] = [];
  const memory = memoryKept(stored);
  const sync = new DiagramSync(
    {
      load: async () => server,
      save: async (d, base): Promise<SaveOutcome> => {
        saves.push(d);
        if (gate) await gate;
        if (failures > 0) {
          failures--;
          throw new Error("down");
        }
        if (base !== server.updatedAt) return { status: "conflict" };
        server = { ...d, updatedAt: `2027-01-01T00:00:0${++revision}.000Z` };
        return { status: "saved", updatedAt: server.updatedAt ?? "" };
      },
    },
    { onRemote: (d) => remotes.push(d), onStatus: (s) => statuses.push(s), onLoadError: () => undefined, onKept: (p) => pending.push(p) },
    0,
    { kept: memory.kept, retryMs: 0 },
  );
  return {
    sync,
    saves,
    remotes,
    pending,
    statuses,
    copy: memory.copy,
    server: () => server,
    setServer: (d: Diagram) => (server = d),
    fail: (times: number) => (failures = times),
    holdSaves: (): (() => void) => {
      let release = (): void => undefined;
      gate = new Promise<void>((resolve) => (release = resolve));
      return release;
    },
  };
}

const places = (d: Diagram | undefined): string[] => (d?.nodes ?? []).map((n) => `${n.id}@${n.position.x}`);

describe("saving when leaving", () => {
  test("saves again when the first save fails, and removes the copy", async () => {
    const h = leaveHarness(diagram([node("a")], T0));
    await h.sync.start();
    h.sync.setLocal(diagram([node("a", 50)], ""));
    h.fail(1);
    const left = h.sync.dispose();
    expect(places(h.copy()?.local)).toEqual(["a@50"]);
    await left;
    expect(h.saves).toHaveLength(2);
    expect(places(h.server())).toEqual(["a@50"]);
    expect(h.copy()).toBeNull();
  });

  test("keeps the copy after two failed saves and tells nobody", async () => {
    const h = leaveHarness(diagram([node("a")], T0));
    await h.sync.start();
    h.sync.setLocal(diagram([node("a", 50)], ""));
    h.fail(9);
    await h.sync.dispose();
    expect(h.saves).toHaveLength(2);
    expect(places(h.copy()?.local)).toEqual(["a@50"]);
    expect(h.pending).toHaveLength(0);
    expect(h.statuses).toHaveLength(0);
  });

  test("a conflict keeps both changes", async () => {
    const h = leaveHarness(diagram([node("a")], T0));
    await h.sync.start();
    h.sync.setLocal(diagram([node("a", 50)], ""));
    h.setServer(diagram([node("a"), node("b")], T1));
    await h.sync.dispose();
    expect(places(h.server())).toEqual(["a@50", "b@0"]);
    expect(h.copy()).toBeNull();
  });

  test("waits for a running save and then saves the newer edit", async () => {
    const h = leaveHarness(diagram([node("a")], T0));
    await h.sync.start();
    const release = h.holdSaves();
    h.sync.setLocal(diagram([node("a", 50)], ""));
    await tick();
    h.sync.setLocal(diagram([node("a", 90)], ""));
    const left = h.sync.dispose();
    expect(h.saves).toHaveLength(1);
    release();
    await left;
    expect(h.saves).toHaveLength(2);
    expect(places(h.server())).toEqual(["a@90"]);
    expect(h.copy()).toBeNull();
  });

  test("a running save that fails with the same content is the first attempt", async () => {
    const h = leaveHarness(diagram([node("a")], T0));
    await h.sync.start();
    h.fail(9);
    const release = h.holdSaves();
    h.sync.setLocal(diagram([node("a", 50)], ""));
    await tick();
    const left = h.sync.dispose();
    release();
    await left;
    expect(h.saves).toHaveLength(2);
    expect(h.copy()).not.toBeNull();
  });
});

describe("recovering a kept change", () => {
  const stored: KeptChange = { id: "old", base: diagram([node("a")], T0), local: diagram([node("a", 50)], T0) };

  test("shows it merged with the newer work without saving, and retry saves it", async () => {
    const h = leaveHarness(diagram([node("a"), node("b")], T1), stored);
    await h.sync.start();
    expect(places(h.remotes[0])).toEqual(["a@50", "b@0"]);
    expect(h.pending).toEqual([true]);
    h.sync.setLocal(diagram([node("a", 50), node("b")], ""));
    await tick();
    expect(h.saves).toHaveLength(0);

    h.fail(1);
    h.sync.retry();
    await tick();
    expect(h.pending).toEqual([true]);
    expect(h.copy()).not.toBeNull();

    h.sync.retry();
    await tick();
    expect(places(h.server())).toEqual(["a@50", "b@0"]);
    expect(h.pending).toEqual([true, false]);
    expect(h.copy()).toBeNull();
  });

  test("a new edit saves it too", async () => {
    const h = leaveHarness(diagram([node("a")], T1), stored);
    await h.sync.start();
    h.sync.setLocal(diagram([node("a", 50)], ""));
    h.sync.setLocal(diagram([node("a", 50), node("c")], ""));
    await tick();
    expect(places(h.server())).toEqual(["a@50", "c@0"]);
    expect(h.copy()).toBeNull();
  });

  test("a copy that was already saved shows nothing", async () => {
    const h = leaveHarness(diagram([node("a", 50)], T1), stored);
    await h.sync.start();
    expect(h.pending).not.toContain(true);
    expect(h.copy()).toBeNull();
  });
});
