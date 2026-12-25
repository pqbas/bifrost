import { describe, expect, test } from "bun:test";
import { ServerLifecycle } from "../../../src/features/system/services/lifecycle.js";

describe("ServerLifecycle", () => {
  test("an idle server stops at once when drained", () => {
    const stops: boolean[] = [];
    const life = new ServerLifecycle({ busy: () => false, stop: (restart) => stops.push(restart) });
    life.drain(true);
    expect(stops).toEqual([true]);
  });

  test("a busy server waits for its deploy to end, then stops once", async () => {
    let busy = true;
    const stops: boolean[] = [];
    const life = new ServerLifecycle({ busy: () => busy, stop: (restart) => stops.push(restart), pollMs: 5 });
    life.drain(false);
    life.drain(true);
    expect(life.draining).toBe(true);
    await Bun.sleep(20);
    expect(stops).toEqual([]);
    busy = false;
    await Bun.sleep(20);
    expect(stops).toEqual([true]);
  });
});
