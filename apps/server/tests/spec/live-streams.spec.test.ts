import { afterEach, describe, expect, test } from "bun:test";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEPLOY_API, type DeployRun, type DeployRunLogResponse, type LogLine, type ProjectResponse } from "@bifrost/shared";
import { SimulatedAws } from "#server/features/deploy/aws/adapters/simulated.js";
import { TerraformCli } from "#server/features/deploy/adapters/terraform-cli.js";
import { FileDeployWorkspace } from "#server/features/deploy/adapters/workspace.js";
import type { TerraformInvocation, TerraformRunner } from "#server/features/deploy/domain/ports.js";
import { DeployService } from "#server/features/deploy/services/deploy-service.js";
import { InMemoryDiagramFeed } from "#server/features/diagram/adapters/memory-feed.js";
import { createProject } from "#server/features/projects/service.js";
import { createApp } from "#server/main.js";
import { FileUnitOfWork } from "#server/storage/uow.js";
import { fakeGenerate, ScriptedTerraform } from "#tests/deploy-fakes.js";
import { FakeUnitOfWork } from "#tests/fakes.js";
import { orderPipeline } from "#tests/fixtures.js";

const QUIET_MS = 300;
const ACCOUNT = "123456789012";

const cleanups: (() => unknown)[] = [];
async function cleanup(): Promise<void> {
  while (cleanups.length) await cleanups.pop()?.();
}
afterEach(cleanup);

async function scratch(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "bifrost-live-"));
  cleanups.push(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

const json = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

interface SseEvent {
  name: string;
  data: any;
}

function lazyClient(res: Response) {
  const reader = (res.body as ReadableStream<Uint8Array>).getReader();
  cleanups.push(() => reader.cancel().catch(() => undefined));
  const decoder = new TextDecoder();
  const events: SseEvent[] = [];
  let text = "";
  let pending: ReturnType<typeof reader.read> | null = null;
  return {
    async readUntilQuiet(): Promise<SseEvent[]> {
      for (;;) {
        pending ??= reader.read();
        const chunk = await Promise.race([pending, Bun.sleep(QUIET_MS).then(() => null)]);
        if (!chunk || chunk.done) return [...events];
        pending = null;
        text += decoder.decode(chunk.value, { stream: true });
        const blocks = text.split("\n\n");
        text = blocks.pop() ?? "";
        for (const block of blocks) {
          const field = (key: string) => block.split("\n").filter((l) => l.startsWith(`${key}:`)).map((l) => l.slice(key.length + 1).trim());
          const name = field("event")[0];
          if (name === "diagram" || name === "status" || name === "log") events.push({ name, data: JSON.parse(field("data").join("\n")) });
        }
      }
    },
  };
}

function browserView(events: SseEvent[]) {
  let status: string | undefined;
  let lines: LogLine[] = [];
  for (const e of events) {
    if (e.name === "status") status = (e.data.run ?? e.data)?.status;
    if (e.name === "log") lines = e.data.reset ? [...e.data.lines] : [...lines, ...e.data.lines];
  }
  return { status, lines };
}

const blockNames = (event: SseEvent | undefined): string[] => (event?.data.diagram ?? event?.data)?.nodes.map((n: { name?: string }) => n.name);

async function diagramSetup() {
  const uow = new FakeUnitOfWork();
  const app = createApp(uow, { log: false, projectsRoot: "/projects", diagramFeed: new InMemoryDiagramFeed() });
  const id = ((await (await app.request("/api/projects", json({ name: "Shop" }))).json()) as ProjectResponse).id;
  const add = async (name: string) => {
    const res = await app.request(`/api/projects/${id}/diagram/changes`, json({ changes: [{ op: "addBlock", kind: "sqs", name }] }));
    expect({ saveStatus: res.status }).toEqual({ saveStatus: 200 });
  };
  const connect = async () => {
    const controller = new AbortController();
    cleanups.push(() => controller.abort());
    return lazyClient(await app.request(`/api/projects/${id}/diagram/events`, { signal: controller.signal }));
  };
  return { uow, add, connect };
}

describe("diagram stream", () => {
  test('a save that lands while the canvas is connecting leaves the client on the latest diagram (blocks ["Late"])', async () => {
    const { uow, add, connect } = await diagramSetup();
    const original = uow.diagrams.get.bind(uow.diagrams);
    let armed = true;
    let save: Promise<void> | undefined;
    uow.diagrams.get = async (projectId) => {
      const stale = original(projectId);
      await stale.catch(() => undefined);
      if (armed) {
        armed = false;
        save = add("Late");
        await Promise.race([save, Bun.sleep(500)]);
      }
      return stale;
    };
    const canvas = await connect();
    await canvas.readUntilQuiet();
    await save;
    const events = await canvas.readUntilQuiet();
    expect({ saveStarted: save !== undefined }).toEqual({ saveStarted: true });
    expect({ lastDiagramBlocks: blockNames(events.at(-1)) }).toEqual({ lastDiagramBlocks: ["Late"] });
  });

  test("a client that did not read during 30 saves gets at most 3 more snapshots, the last one with all 30 blocks", async () => {
    const { add, connect } = await diagramSetup();
    const canvas = await connect();
    const before = (await canvas.readUntilQuiet()).length;
    const names = Array.from({ length: 30 }, (_, i) => `Q${i}`);
    for (const name of names) await add(name);
    const after = (await canvas.readUntilQuiet()).slice(before);
    expect({ snapshotsReceived: after.length, atMost3: after.length <= 3 }).toMatchObject({ atMost3: true });
    expect({ lastDiagramBlocks: blockNames(after.at(-1)) }).toEqual({ lastDiagramBlocks: names });
  });
});

async function deployHeldAtPlan(runner: TerraformRunner, terraform: ScriptedTerraform) {
  const dir = await scratch();
  const uow = new FileUnitOfWork(join(dir, "projects"));
  const deploy = new DeployService({ uow, workspace: new FileDeployWorkspace(), runner, aws: new SimulatedAws(), simulated: true, generate: fakeGenerate });
  let calls = 0;
  let trap: { at: number; fire: () => Promise<void> } | null = null;
  const methods = deploy as unknown as Record<string, unknown>;
  for (const name of Object.getOwnPropertyNames(DeployService.prototype)) {
    const original = methods[name];
    if (name === "constructor" || typeof original !== "function") continue;
    methods[name] = (...args: unknown[]) => {
      const result = original.apply(deploy, args);
      if (!trap || !(result instanceof Promise) || calls++ !== trap.at) return result;
      const { fire } = trap;
      trap = null;
      return result.then(async (stale) => (await fire(), stale));
    };
  }
  const app = createApp(uow, { log: false, deploy });
  const id = (await createProject(uow, "Orders")).id;
  await uow.run((tx) => tx.diagrams.update(id, orderPipeline()));
  const gate = terraform.hold("plan");
  cleanups.push(() => deploy.shutdown());
  const res = await app.request(DEPLOY_API.start(id), json({ kind: "deploy", account: ACCOUNT }));
  expect({ startStatus: res.status }).toEqual({ startStatus: 202 });
  const run = (await res.json()) as DeployRun;
  await gate.reached;
  await Bun.sleep(30);
  const finish = async () => {
    gate.release();
    await deploy.idle(id);
  };
  const connect = async () => {
    const controller = new AbortController();
    cleanups.push(() => controller.abort());
    return lazyClient(await app.request(DEPLOY_API.events(id), { signal: controller.signal }));
  };
  const serverLines = async () => ((await (await app.request(DEPLOY_API.runLog(id, run.id))).json()) as DeployRunLogResponse).lines;
  const fireAfterServiceCall = (at: number, fire: () => Promise<void>) => {
    calls = 0;
    trap = { at, fire };
  };
  return { connect, finish, serverLines, fireAfterServiceCall };
}

describe("deploy stream", () => {
  test("a run that finishes while the Deploy panel is connecting ends as succeeded with every log line exactly once", async () => {
    const BEFORE_FIRST_READ = -1;
    for (let at = BEFORE_FIRST_READ; at < 40; at++) {
      const terraform = new ScriptedTerraform();
      const run = await deployHeldAtPlan(terraform, terraform);
      let fired = at === BEFORE_FIRST_READ;
      let finished: Promise<void> | undefined;
      if (at !== BEFORE_FIRST_READ) {
        run.fireAfterServiceCall(at, async () => {
          fired = true;
          finished = run.finish();
          await Promise.race([finished, Bun.sleep(1000)]);
        });
      }
      const panel = await run.connect();
      if (at === BEFORE_FIRST_READ) {
        await Bun.sleep(30);
        finished = run.finish();
        await finished;
      }
      await panel.readUntilQuiet();
      if (!fired) break;
      await finished;
      const seen = browserView(await panel.readUntilQuiet());
      const expected = await run.serverLines();
      const when = at === BEFORE_FIRST_READ ? "before the first read" : `during server step ${at}`;
      expect({ when, status: seen.status, lines: seen.lines.length }).toEqual({ when, status: "succeeded", lines: expected.length });
      expect({ when, log: seen.lines.map((l) => l.text) }).toEqual({ when, log: expected.map((l) => l.text) });
      await cleanup();
    }
  }, 60_000);

  test("a client that did not read during 3000 log lines gets a log with reset: true and ends with the server's log and status succeeded", async () => {
    const terraform = new ScriptedTerraform();
    const noisy: TerraformRunner = {
      async run(command, invocation) {
        const result = await terraform.run(command, invocation);
        if (command.op === "plan") {
          for (let i = 0; i < 3000; i++) {
            invocation.onLine(JSON.stringify({ "@message": `noise ${i}`, type: "log" }));
            await Bun.sleep(1);
          }
        }
        return result;
      },
    };
    const run = await deployHeldAtPlan(noisy, terraform);
    const panel = await run.connect();
    const before = (await panel.readUntilQuiet()).length;
    await run.finish();
    const events = await panel.readUntilQuiet();
    const seen = browserView(events);
    const expected = await run.serverLines();
    const receivedReset = events.slice(before).some((e) => e.name === "log" && e.data.reset === true);
    expect({ receivedReset }).toEqual({ receivedReset: true });
    expect({ status: seen.status, lines: seen.lines.length }).toEqual({ status: "succeeded", lines: expected.length });
    expect({ logEqualsServerLog: seen.lines.every((l, i) => l.text === expected[i]?.text) }).toEqual({ logEqualsServerLog: true });
  }, 60_000);
});

async function fakeBinary(dir: string, body: string): Promise<string> {
  const path = join(dir, "terraform");
  await writeFile(path, `#!/bin/sh\n${body}\n`);
  await chmod(path, 0o755);
  return path;
}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe("terraform process", () => {
  for (const [situation, trap] of [
    ["a child that stops when asked", ""],
    ["a child that ignores SIGINT and SIGTERM", "trap '' INT TERM"],
  ] as const) {
    test(`when handling an output line throws, with ${situation}, run rejects with "boom" and the child is no longer alive`, async () => {
      const dir = await scratch();
      const pidFile = join(dir, "pid");
      const selfEndingWait = "i=0\nwhile [ $i -lt 450 ]; do sleep 0.2; i=$((i+1)); done";
      const binary = await fakeBinary(dir, `${trap}\necho $$ > '${pidFile}'\necho '{"@message":"hello"}'\n${selfEndingWait}`);
      let pid = 0;
      cleanups.push(() => pid && alive(pid) && process.kill(pid, "SIGKILL"));
      const invocation = {
        projectId: "p1",
        cwd: dir,
        aws: null,
        gcp: null,
        signal: new AbortController().signal,
        onLine: () => {
          throw new Error("boom");
        },
      } as unknown as TerraformInvocation;
      const error = await new TerraformCli(binary, join(dir, "plugin-cache"))
        .run({ op: "apply", planFile: "plan.tfplan" }, invocation)
        .then(() => "resolved", (err: Error) => err.message);
      pid = Number((await Bun.file(pidFile).text().catch(() => "0")).trim());
      expect({ error, childStarted: pid > 0 }).toEqual({ error: "boom", childStarted: true });
      expect({ childAlive: alive(pid) }).toEqual({ childAlive: false });
    }, 75_000);
  }
});
