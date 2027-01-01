import { expect, test } from "bun:test";
import type { DeployLogEvent, DeployStatusResponse, LogLine } from "@bifrost/shared";
import { FileDeployWorkspace } from "#server/features/deploy/adapters/workspace.js";
import { LiveDeploy, PENDING_EVENTS_LIMIT } from "#server/features/deploy/services/live-deploy.js";
import { RunFeed, type DeployEvent, type DeployListener } from "#server/features/deploy/services/run-feed.js";
import { captureLog } from "#tests/captured-log.js";

class NoDisk extends FileDeployWorkspace {
  override async appendLog(): Promise<void> {}
}

const lines = (from: number, count: number): LogLine[] => Array.from({ length: count }, (_, i) => ({ step: "apply", text: `line ${from + i}`, level: "info" }));
// The stream never looks inside a status, so a number is enough to tell them apart.
const statusOf = (version: number) => ({ version }) as unknown as DeployStatusResponse;

class FakeDeploy {
  readonly feed: RunFeed;
  version = 1;
  duringStatus: (() => void)[] = [];

  constructor() {
    const { log } = captureLog();
    this.feed = new RunFeed(new NoDisk(log), log);
    this.feed.resetLog("p1", "r1");
  }

  open(projectId: string, listener: DeployListener): () => void {
    return this.feed.subscribe(projectId, listener);
  }

  async status(): Promise<DeployStatusResponse> {
    this.duringStatus.shift()?.();
    return statusOf(this.version);
  }

  async log(projectId: string, onCaptured: () => void = () => undefined): Promise<DeployLogEvent | null> {
    const cached = this.feed.snapshotLog(projectId, "r1");
    onCaptured();
    return cached && { runId: "r1", lines: cached };
  }

  push(added: LogLine[]): void {
    this.feed.push("p1", "/p", "r1", added);
  }

  emitStatus(version: number): void {
    this.version = version;
    this.feed.emit("p1", { name: "status", data: statusOf(version) });
  }

  cached(): LogLine[] {
    return this.feed.cachedLog("p1", "r1") ?? [];
  }
}

function setup() {
  const deploy = new FakeDeploy();
  const live = new LiveDeploy(deploy, "p1", () => undefined);
  const drain = async (): Promise<DeployEvent[]> => {
    const all: DeployEvent[] = [];
    for (let batch = await live.next(); batch.length; batch = await live.next()) all.push(...batch);
    return all;
  };
  return { deploy, live, drain };
}

const clientLog = (events: DeployEvent[]): LogLine[] =>
  events.reduce<LogLine[]>((log, e) => (e.name !== "log" ? log : e.data.reset ? e.data.lines : [...log, ...e.data.lines]), []);

test("lines still waiting in the batch when the client connects arrive once", async () => {
  const { deploy, drain } = setup();
  deploy.duringStatus.push(() => deploy.push(lines(0, 3)));
  const events = await drain();
  deploy.push(lines(3, 2));
  deploy.feed.flush("p1");
  events.push(...(await drain()));
  expect(events.map((e) => e.name)).toEqual(["status", "log", "log"]);
  expect(clientLog(events)).toEqual(lines(0, 5));
});

test("a status sent during the first read is kept and arrives last", async () => {
  const { deploy, drain } = setup();
  deploy.duringStatus.push(() => deploy.emitStatus(2));
  const events = await drain();
  expect(events.map((e) => e.name)).toEqual(["status", "log", "status"]);
  expect(events.at(-1)?.data).toEqual(statusOf(2));
});

test("the limit itself is still sent event by event", async () => {
  const { deploy, drain } = setup();
  await drain();
  for (let i = 0; i < PENDING_EVENTS_LIMIT; i++) deploy.emitStatus(i);
  expect(await drain()).toHaveLength(PENDING_EVENTS_LIMIT);
});

test("past the limit the client gets the status and the whole log, and later lines continue from there", async () => {
  const { deploy, live, drain } = setup();
  await drain();
  for (let i = 0; i < 30; i++) {
    deploy.push(lines(i * 100, 100));
    deploy.feed.flush("p1");
  }
  deploy.emitStatus(7);
  const resync = await live.next();
  expect(resync).toEqual([
    { name: "status", data: statusOf(7) },
    { name: "log", data: { runId: "r1", lines: deploy.cached(), reset: true } },
  ]);
  deploy.push(lines(3000, 2));
  deploy.feed.flush("p1");
  const later = await drain();
  expect(later).toHaveLength(1);
  expect(clientLog([...resync, ...later])).toEqual(lines(0, 3002));
});

test("passing the limit again during a resync repeats it before sending anything", async () => {
  const { deploy, drain } = setup();
  const burst = (from: number, version: number) => () => {
    deploy.push(lines(from, PENDING_EVENTS_LIMIT + 1));
    deploy.feed.flush("p1");
    deploy.emitStatus(version);
  };
  deploy.duringStatus.push(burst(0, 2), burst(PENDING_EVENTS_LIMIT + 1, 3));
  const events = await drain();
  expect(events.map((e) => e.name)).toEqual(["status", "log"]);
  expect(events[0]?.data).toEqual(statusOf(3));
  expect(clientLog(events)).toEqual(lines(0, 2 * (PENDING_EVENTS_LIMIT + 1)));
});
