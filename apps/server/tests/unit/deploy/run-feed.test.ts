import { expect, test } from "bun:test";
import type { LogLine } from "@bifrost/shared";
import { FileDeployWorkspace } from "#server/features/deploy/adapters/workspace.js";
import { RunFeed, type DeployEvent } from "#server/features/deploy/services/run-feed.js";
import { captureLog } from "#tests/captured-log.js";

const line = (text: string): LogLine => ({ step: "prepare", text, level: "info" });

class FirstWriteFails extends FileDeployWorkspace {
  readonly written: string[] = [];
  private calls = 0;

  override async appendLog(_folder: string, _runId: string, lines: LogLine[]): Promise<void> {
    if (this.calls++ === 0) throw new Error("disk full");
    this.written.push(...lines.map((l) => l.text));
  }
}

test("a listener that throws leaves one entry and the others still receive the event", () => {
  const { log, firstLines } = captureLog();
  const feed = new RunFeed(new FileDeployWorkspace(log), log);
  const received: DeployEvent[] = [];
  feed.subscribe("p1", () => {
    throw new Error("closed stream");
  });
  feed.subscribe("p1", (event) => received.push(event));
  const event: DeployEvent = { name: "log", data: { runId: "r1", lines: [] } };
  feed.emit("p1", event);
  expect(received).toEqual([event]);
  expect(firstLines()).toEqual(["error [deploy] deploy event listener of project p1 failed: closed stream"]);
});

test("a batch that can't be written leaves one entry and the next one is written", async () => {
  const { log, firstLines } = captureLog();
  const workspace = new FirstWriteFails(log);
  const feed = new RunFeed(workspace, log);
  feed.push("p1", "/p", "r1", [line("one")]);
  await feed.drained("p1");
  feed.push("p1", "/p", "r1", [line("two")]);
  await feed.drained("p1");
  expect(workspace.written).toEqual(["two"]);
  expect(firstLines()).toEqual(["error [deploy] deploy log of run r1 could not be written: disk full"]);
});

test("a log snapshot sends the waiting lines first, so later events only hold new ones", async () => {
  const { log } = captureLog();
  const feed = new RunFeed(new FirstWriteFails(log), log);
  const sent: string[][] = [];
  feed.subscribe("p1", (event) => event.name === "log" && sent.push(event.data.lines.map((l) => l.text)));
  feed.resetLog("p1", "r1");
  feed.push("p1", "/p", "r1", [line("one"), line("two")]);
  expect(feed.snapshotLog("p1", "other")).toBeNull();
  expect(sent).toEqual([]);
  expect(feed.snapshotLog("p1", "r1")?.map((l) => l.text)).toEqual(["one", "two"]);
  expect(sent).toEqual([["one", "two"]]);
  feed.push("p1", "/p", "r1", [line("three")]);
  await feed.drained("p1");
  expect(sent).toEqual([["one", "two"], ["three"]]);
});
