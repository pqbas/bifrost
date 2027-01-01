import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { Diagram } from "@bifrost/shared";
import { keptChangesOf } from "../src/diagram/kept-change";

const diagram = (x: number): Diagram => ({ version: 1, name: "D", nodes: [{ id: "a", kind: "lambda", position: { x, y: 0 } }], edges: [], zones: [], updatedAt: "2026-12-01T00:00:00.000Z" });

const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
let items: Map<string, string>;

const install = (storage: Pick<Storage, "getItem" | "setItem" | "removeItem">): void => {
  Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true, value: storage });
};

beforeEach(() => {
  items = new Map();
  install({
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  });
});

afterEach(() => {
  if (original) Object.defineProperty(globalThis, "localStorage", original);
  else Reflect.deleteProperty(globalThis, "localStorage");
});

describe("kept change", () => {
  test("belongs to one project", () => {
    const id = keptChangesOf("one").write(diagram(0), diagram(9));
    expect(keptChangesOf("one").read()).toEqual({ id: id ?? "", base: diagram(0), local: diagram(9) });
    expect(keptChangesOf("two").read()).toBeNull();
  });

  test.each(["{", "null", '{"id":"x","base":{},"local":{}}'])("removes the corrupt value %s", (raw) => {
    keptChangesOf("one").write(diagram(0), diagram(9));
    const key = [...items.keys()][0] ?? "";
    items.set(key, raw);
    expect(keptChangesOf("one").read()).toBeNull();
    expect(items.size).toBe(0);
  });

  test("an id only removes its own copy", () => {
    const kept = keptChangesOf("one");
    const first = kept.write(diagram(0), diagram(1));
    const second = kept.write(diagram(0), diagram(2));
    kept.remove(first ?? "");
    expect(kept.read()?.id).toBe(second ?? "");
    kept.remove(second ?? "");
    expect(kept.read()).toBeNull();
  });

  test("a blocked storage never throws", () => {
    const blocked = (): never => {
      throw new Error("blocked");
    };
    install({ getItem: blocked, setItem: blocked, removeItem: blocked });
    const kept = keptChangesOf("one");
    expect(kept.write(diagram(0), diagram(1))).toBeNull();
    expect(kept.read()).toBeNull();
    kept.remove();
  });
});
