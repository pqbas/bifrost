import { describe, expect, test } from "bun:test";
import type { BlockKind, Diagram, DiagramNode } from "@bifrost/shared";
import type { HandoffPlan } from "../../../src/features/handoff/domain/sync.js";
import { edge, node } from "../../fixtures.js";
import { fileOf, pathsOf, plan, withNodes, withProps } from "../../handoff-plan.js";

const IDLE = "Nothing in the diagram calls it yet. Whoever has permission can call its URL.";
const PUBSUB_SENTENCE = 'Receives each message of Pub/Sub "Jobs" as an HTTP POST, with the data in message.data in base64.';

const api = node("api", "cloudRun", "Api");
const worker = node("worker", "cloudFunctions", "Worker");

const withTriggerAndDatabase = (n: DiagramNode): Diagram =>
  withNodes([node("jobs", "pubsub", "Jobs"), n, node("orders", "firestore", "Orders")], [edge("jobs", n.id), edge(n.id, "orders")]);
const withService = (n: DiagramNode): Diagram => withNodes([n, node("pay", "externalService", "Payments")], [edge(n.id, "pay")]);
const folderOf = (p: HandoffPlan, slug: string): string[] => pathsOf(p).filter((path) => path.startsWith(`code/${slug}/`));

describe("Cloud Functions Node starter", () => {
  const fn = withProps(worker, { kind: "cloudFunctions", entryPoint: "processJob" });
  const expectWorking = (p: HandoffPlan): void => {
    expect(folderOf(p, "worker")).toEqual(["code/worker/HANDOFF.md", "code/worker/index.mjs", "code/worker/package.json"]);
    const code = fileOf(p, "code/worker/index.mjs");
    expect(code).toContain(' * Cloud Function "Worker".');
    expect(code).toContain("async function handle(request, response) {");
    expect(code).toContain("response.status(200).json({ ok: true });");
    expect(code).toContain("export { handle as processJob };");
    expect(JSON.parse(fileOf(p, "code/worker/package.json"))).toEqual({
      name: "worker",
      private: true,
      type: "module",
      main: "index.mjs",
      dependencies: { "@google-cloud/functions-framework": "^3.0.0 || ^4.0.0" },
    });
  };

  test("with no connections it answers and says nothing calls it", () => {
    const p = plan(withNodes([fn]));
    expectWorking(p);
    const code = fileOf(p, "code/worker/index.mjs");
    expect(code).toContain(` * ${IDLE}\n`);
    expect(code).not.toContain("Environment variables");
    expect(code).not.toContain("readSecret");
  });

  test("connected, it names its trigger and variables", () => {
    const p = plan(withTriggerAndDatabase(fn));
    expectWorking(p);
    const code = fileOf(p, "code/worker/index.mjs");
    expect(code).toContain(` * ${PUBSUB_SENTENCE}\n`);
    expect(code).toContain(' * - process.env.ORDERS_DATABASE: Id of the database Firestore "Orders"\n');
    expect(code).not.toContain(IDLE);
    expect(code).not.toContain("readSecret");
  });

  test("an external service adds the secret reader", () => {
    const code = fileOf(plan(withService(fn)), "code/worker/index.mjs");
    expect(code).toContain("async function readSecret(name) {");
    expect(code).toContain(" * - process.env.PAYMENTS_SECRET_NAME: ");
  });
});

describe("Cloud Functions Python starter", () => {
  const fn = withProps(worker, { kind: "cloudFunctions", runtime: "python313", entryPoint: "process_job" });
  const expectWorking = (p: HandoffPlan): void => {
    expect(folderOf(p, "worker")).toEqual(["code/worker/HANDOFF.md", "code/worker/main.py", "code/worker/requirements.txt"]);
    const code = fileOf(p, "code/worker/main.py");
    expect(code).toContain('"""Cloud Function "Worker".');
    expect(code).toContain("def _handle(request):");
    expect(code).toContain('return {"ok": True}, 200');
    expect(code).toContain('globals()["process_job"] = _handle');
    expect(fileOf(p, "code/worker/requirements.txt")).toBe("functions-framework==3.*\n");
  };

  test("with no connections it answers and says nothing calls it", () => {
    const p = plan(withNodes([fn]));
    expectWorking(p);
    const code = fileOf(p, "code/worker/main.py");
    expect(code).toContain(`\n${IDLE}\n`);
    expect(code).not.toContain("Environment variables");
    expect(code).not.toContain("read_secret");
  });

  test("connected, it names its trigger and variables", () => {
    const p = plan(withTriggerAndDatabase(fn));
    expectWorking(p);
    const code = fileOf(p, "code/worker/main.py");
    expect(code).toContain(`\n${PUBSUB_SENTENCE}\n`);
    expect(code).toContain('\n- ORDERS_DATABASE: Id of the database Firestore "Orders');
    expect(code).not.toContain(IDLE);
    expect(code).not.toContain("read_secret");
  });

  test("an external service adds the secret reader", () => {
    const code = fileOf(plan(withService(fn)), "code/worker/main.py");
    expect(code).toContain("def read_secret(name):");
    expect(code).toContain("\n- PAYMENTS_SECRET_NAME: ");
  });
});

describe("Cloud Run starter", () => {
  const run = withProps(api, { kind: "cloudRun", containerPort: 9090 });
  const expectWorking = (p: HandoffPlan): void => {
    expect(folderOf(p, "api")).toEqual(["code/api/Dockerfile", "code/api/HANDOFF.md", "code/api/package.json", "code/api/server.mjs"]);
    const code = fileOf(p, "code/api/server.mjs");
    expect(code).toContain(' * Cloud Run service "Api".');
    expect(code).toContain("const server = createServer((request, response) => {");
    expect(code).toContain('response.writeHead(200, { "content-type": "application/json" });');
    expect(code).toContain("response.end(JSON.stringify({ ok: true }));");
    expect(code).toContain("server.listen(Number(process.env.PORT ?? 8080));");
    expect(JSON.parse(fileOf(p, "code/api/package.json"))).toEqual({ name: "api", private: true, type: "module", scripts: { start: "node server.mjs" } });
    const dockerfile = fileOf(p, "code/api/Dockerfile");
    expect(dockerfile).toContain('# Image of the Cloud Run service "Api".');
    expect(dockerfile).toContain("the port in the block properties (9090)");
    expect(dockerfile).toContain("\nFROM node:24-slim\n");
    expect(dockerfile).toContain('\nCMD ["node", "server.mjs"]\n');
  };

  test("with no connections it answers and says nothing calls it", () => {
    const p = plan(withNodes([run]));
    expectWorking(p);
    const code = fileOf(p, "code/api/server.mjs");
    expect(code).toContain(` * ${IDLE}\n`);
    expect(code).not.toContain("Environment variables");
    expect(code).not.toContain("readSecret");
  });

  test("connected, it names its trigger and variables", () => {
    const p = plan(withTriggerAndDatabase(run));
    expectWorking(p);
    const code = fileOf(p, "code/api/server.mjs");
    expect(code).toContain(` * ${PUBSUB_SENTENCE}\n`);
    expect(code).toContain(' * - process.env.ORDERS_DATABASE: Id of the database Firestore "Orders"\n');
    expect(code).not.toContain(IDLE);
    expect(code).not.toContain("readSecret");
  });

  test("an external service adds the secret reader", () => {
    const code = fileOf(plan(withService(run)), "code/api/server.mjs");
    expect(code).toContain("export async function readSecret(name) {");
    expect(code).toContain(" * - process.env.PAYMENTS_SECRET_NAME: ");
  });
});

test("Google Cloud starters list the manual variables of the block", () => {
  const environment = [{ key: "LOG_LEVEL", value: "debug" }];
  const line = "LOG_LEVEL: Manual variable set in the block properties";
  const p = plan(
    withNodes([
      withProps(api, { kind: "cloudRun", environment }),
      withProps(worker, { kind: "cloudFunctions", environment }),
      withProps(node("report", "cloudFunctions", "Report"), { kind: "cloudFunctions", runtime: "python313", environment }),
    ]),
  );
  expect(fileOf(p, "code/api/server.mjs")).toContain(` * - process.env.${line}`);
  expect(fileOf(p, "code/worker/index.mjs")).toContain(` * - process.env.${line}`);
  expect(fileOf(p, "code/report/main.py")).toContain(`\n- ${line}`);
});

describe("Google Cloud starter per trigger", () => {
  const TRIGGERS: ReadonlyArray<readonly [BlockKind, string]> = [
    ["gcpApiGateway", 'Answers HTTP requests from API Gateway "Source".'],
    ["cloudLoadBalancing", 'Answers HTTP requests from Cloud Load Balancing "Source".'],
    ["pubsub", 'Receives each message of Pub/Sub "Source" as an HTTP POST, with the data in message.data in base64.'],
    ["eventarc", 'Receives the events of Eventarc "Source" as an HTTP POST in CloudEvents format.'],
    ["cloudScheduler", 'Is called on a schedule by Cloud Scheduler "Source", with an HTTP POST.'],
    ["workflows", 'Is a step of the Workflows "Source" workflow, called with an HTTP POST.'],
  ];
  const TARGETS: ReadonlyArray<readonly [BlockKind, string]> = [
    ["cloudRun", "server.mjs"],
    ["cloudFunctions", "index.mjs"],
  ];
  const cases = TRIGGERS.flatMap(([source, sentence]) => TARGETS.map(([target, entry]) => ({ source, target, entry, sentence })));

  test.each(cases)("$source → $target", ({ source, target, entry, sentence }) => {
    const code = fileOf(plan(withNodes([node("s", source, "Source"), node("t", target, "Target")], [edge("s", "t")])), `code/target/${entry}`);
    expect(code).toContain(` * ${sentence}\n`);
    expect(code).not.toContain("Nothing in the diagram calls it yet");
  });

  test("a block with two triggers names both", () => {
    const p = plan(withNodes([node("jobs", "pubsub", "Jobs"), node("cron", "cloudScheduler", "Nightly"), api], [edge("jobs", "api"), edge("cron", "api")]));
    expect(fileOf(p, "code/api/server.mjs")).toContain(` * ${PUBSUB_SENTENCE} Is called on a schedule by Cloud Scheduler "Nightly", with an HTTP POST.\n`);
  });
});

describe("Google Cloud blocks with no starter", () => {
  const CONFIG_KINDS: BlockKind[] = ["gcpApiGateway", "cloudScheduler", "cloudSql", "cloudStorage", "eventarc", "firestore", "memorystore", "pubsub", "vertexAi", "workflows"];

  test.each(CONFIG_KINDS)("%s gets only a handoff doc", (kind) => {
    const p = plan(withNodes([node("b", kind, "Block")]));
    expect(pathsOf(p)).toEqual(["HANDOFF.md", "code/block/HANDOFF.md"]);
    expect(p.view.blocks).toHaveLength(1);
    expect(p.view.blocks[0]).toMatchObject({ kind, mode: "config", slug: "block", entryFile: null, placeholder: false, files: ["HANDOFF.md"] });
  });

  test("cloudLoadBalancing gets no folder", () => {
    const p = plan(withNodes([node("b", "cloudLoadBalancing", "Block")]));
    expect(pathsOf(p)).toEqual(["HANDOFF.md"]);
    expect(p.view.blocks).toEqual([]);
  });
});
