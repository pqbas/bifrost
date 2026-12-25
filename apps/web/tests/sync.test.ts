import { describe, expect, test } from "bun:test";
import type { Diagram, DiagramNode } from "@bifrost/shared";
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
