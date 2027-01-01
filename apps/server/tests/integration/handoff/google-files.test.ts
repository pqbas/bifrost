import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { saveDiagram } from "../../../src/features/diagram/services/diagram.js";
import { createProject } from "../../../src/features/projects/service.js";
import { FileUnitOfWork } from "../../../src/storage/uow.js";
import { edge, node } from "../../fixtures.js";
import { withNodes, withProps } from "../../handoff-plan.js";

let dir = "";
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "bifrost-google-handoff-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const gateway = node("gw", "gcpApiGateway", "Public API");
const api = node("api", "cloudRun", "Api");
const jobs = node("jobs", "pubsub", "Jobs");
const worker = node("worker", "cloudFunctions", "Worker");
const orders = node("orders", "firestore", "Orders");
const wires = [edge("gw", "api"), edge("api", "jobs"), edge("jobs", "worker"), edge("worker", "orders")];

const DOCS = [
  ["public-api", '# API Gateway "Public API"', 'API Gateway "Public API" sends its requests to Cloud Run "Api".'],
  ["api", '# Cloud Run "Api"', 'Cloud Run "Api" can use Pub/Sub "Jobs" (JOBS_TOPIC).'],
  ["jobs", '# Pub/Sub "Jobs"', 'Pub/Sub "Jobs" sends every message to Cloud Functions "Worker".'],
  ["worker", '# Cloud Functions "Worker"', 'Cloud Functions "Worker" can use Firestore "Orders" (ORDERS_DATABASE).'],
  ["orders", '# Firestore "Orders"', 'Cloud Functions "Worker" can use Firestore "Orders" (ORDERS_DATABASE).'],
] as const;

async function setup() {
  const uow = new FileUnitOfWork(join(dir, "projects"));
  const project = await createProject(uow, "Shop");
  await saveDiagram(uow, project.id, withNodes([gateway, api, jobs, worker, orders], wires));
  const read = (...path: string[]): Promise<string> => Bun.file(join(project.folder, ...path)).text();
  const expectDocs = async (): Promise<void> => {
    const projectDoc = await read("HANDOFF.md");
    expect(projectDoc).toContain('# Technical handoff for "Shop"');
    expect(projectDoc).toContain('- API Gateway "Public API" → Cloud Run "Api" → Pub/Sub "Jobs" → Cloud Functions "Worker" → Firestore "Orders"');
    for (const [slug, heading, connection] of DOCS) {
      const doc = await read("code", slug, "HANDOFF.md");
      expect(doc.split("\n")[0]).toBe(heading);
      expect(doc).toContain(connection);
    }
  };
  return { uow, project, read, expectDocs };
}

describe("Google Cloud handoff files on disk", () => {
  test("a save writes the docs and working starters", async () => {
    const { project, read, expectDocs } = await setup();
    await expectDocs();
    const server = await read("code", "api", "server.mjs");
    expect(server).toContain('Answers HTTP requests from API Gateway "Public API".');
    expect(server).toContain("createServer(");
    expect(await read("code", "api", "Dockerfile")).toContain('CMD ["node", "server.mjs"]');
    expect(JSON.parse(await read("code", "api", "package.json"))).toMatchObject({ name: "api", scripts: { start: "node server.mjs" } });
    const handler = await read("code", "worker", "index.mjs");
    expect(handler).toContain("process.env.ORDERS_DATABASE");
    expect(handler).toContain("export { handle as handler };");
    expect(JSON.parse(await read("code", "worker", "package.json"))).toMatchObject({ name: "worker", main: "index.mjs" });
    for (const slug of ["public-api", "jobs", "orders"]) expect(await readdir(join(project.folder, "code", slug))).toEqual(["HANDOFF.md"]);
  });

  test("the next save keeps edited code and complete docs", async () => {
    const { uow, project, read, expectDocs } = await setup();
    const server = "// my own server\n";
    const handler = "export const handler = (_req, res) => res.send('mine');\n";
    await writeFile(join(project.folder, "code", "api", "server.mjs"), server);
    await writeFile(join(project.folder, "code", "worker", "index.mjs"), handler);
    const changed = withNodes(
      [gateway, withProps(api, { kind: "cloudRun", containerPort: 9090 }), jobs, worker, orders, node("cron", "cloudScheduler", "Nightly")],
      [...wires, edge("api", "orders"), edge("cron", "worker")],
    );
    await saveDiagram(uow, project.id, changed);
    expect(await read("code", "api", "server.mjs")).toBe(server);
    expect(await read("code", "worker", "index.mjs")).toBe(handler);
    expect(await read("code", "api", "Dockerfile")).toContain("(9090)");
    await expectDocs();
  });
});
