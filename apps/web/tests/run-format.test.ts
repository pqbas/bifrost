import { describe, expect, test } from "bun:test";
import type { LogLine, RunStep } from "@bifrost/shared";
import { duration, isLive, linesByStep, runElapsed, runStatusText, stepElapsed, stepHint, stepTitle } from "../src/deploy/run-format";
import { run } from "./helpers";

describe("run formatting", () => {
  test("durations read as seconds, minutes and hours", () => {
    expect(duration(-5000)).toBe("0s");
    expect(duration(59_400)).toBe("59s");
    expect(duration(61_000)).toBe("1m 1s");
    expect(duration(3_600_000 + 120_000)).toBe("1h 2m");
  });

  test("a step's elapsed time runs until now while it is open", () => {
    const step: RunStep = { id: "plan", status: "running", startedAt: "2026-12-01T10:00:00.000Z", finishedAt: null };
    expect(stepElapsed({ ...step, startedAt: null }, 0)).toBeNull();
    expect(stepElapsed(step, Date.parse("2026-12-01T10:00:42.000Z"))).toBe("42s");
    expect(stepElapsed({ ...step, finishedAt: "2026-12-01T10:01:30.000Z" }, Date.parse("2026-12-02T00:00:00.000Z"))).toBe("1m 30s");
    expect(runElapsed(run({ finishedAt: "2026-12-01T10:05:00.000Z" }), 0)).toBe("5m 0s");
  });

  test("destroy runs get their own titles, hints and status text", () => {
    expect(stepTitle("apply", "deploy")).toBe("terraform apply");
    expect(stepTitle("apply", "destroy")).toBe("terraform destroy");
    expect(stepTitle("plan", "destroy")).toBe("terraform plan -destroy");
    expect(stepHint("outputs", "destroy")).toBe("Registra lo que quedó en la nube");
    expect(runStatusText(run({ status: "succeeded" }))).toBe("Desplegado");
    expect(runStatusText(run({ status: "succeeded", kind: "destroy" }))).toBe("Destruido");
    expect(runStatusText(run({ status: "review" }))).toBe("Esperando revisión");
  });

  test("log lines group by step in order", () => {
    const lines: LogLine[] = [
      { step: "init", text: "a", level: "info" },
      { step: "plan", text: "b", level: "info" },
      { step: "init", text: "c", level: "ok" },
    ];
    const grouped = linesByStep(lines);
    expect([...grouped.keys()]).toEqual(["init", "plan"]);
    expect(grouped.get("init")?.map((l) => l.text)).toEqual(["a", "c"]);
  });

  test("only running runs are live", () => {
    expect(isLive(run({ status: "running" }))).toBe(true);
    expect(isLive(run({ status: "review" }))).toBe(false);
    expect(isLive(null)).toBe(false);
  });
});
