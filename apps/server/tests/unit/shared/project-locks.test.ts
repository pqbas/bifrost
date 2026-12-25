import { describe, expect, test } from "bun:test";
import { Conflict } from "../../../src/shared/errors.js";
import { ProjectLocks } from "../../../src/shared/project-locks.js";

describe("ProjectLocks", () => {
  test("one operation per project, with a Spanish message naming the busy one", () => {
    const locks = new ProjectLocks();
    locks.acquire("a", "deploy");
    expect(() => locks.acquire("a", "github")).toThrow(Conflict);
    expect(() => locks.acquire("a", "github")).toThrow(/despliegue en curso/);
    expect(() => locks.acquire("a", "deploy")).toThrow(/despliegue en curso/);
    locks.acquire("b", "github");
    expect(() => locks.acquire("b", "deploy")).toThrow(/operación de GitHub en curso/);
    expect(locks.holds("a", "deploy")).toBe(true);
    expect(locks.holdsAny("github")).toBe(true);
  });

  test("only the holder releases the lock", () => {
    const locks = new ProjectLocks();
    locks.acquire("a", "deploy");
    locks.release("a", "github");
    expect(locks.holds("a", "deploy")).toBe(true);
    locks.release("a", "deploy");
    expect(locks.holds("a", "deploy")).toBe(false);
    expect(locks.holdsAny("deploy")).toBe(false);
  });

  test("with releases the lock even when the work fails", async () => {
    const locks = new ProjectLocks();
    await expect(locks.with("a", "github", async () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    expect(await locks.with("a", "deploy", async () => "ok")).toBe("ok");
    expect(locks.holdsAny("deploy")).toBe(false);
  });
});
