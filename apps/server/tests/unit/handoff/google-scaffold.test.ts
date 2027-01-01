import { describe, expect, test } from "bun:test";
import type { HandoffBlock } from "@bifrost/shared";
import { saveDiagram } from "../../../src/features/diagram/services/diagram.js";
import { getHandoff } from "../../../src/features/handoff/services/handoff.js";
import { FakeDiagramRepository, FakeProjectRepository, FakeUnitOfWork, project } from "../../fakes.js";
import { edge, node } from "../../fixtures.js";
import { withNodes, withProps } from "../../handoff-plan.js";

const newUow = () => new FakeUnitOfWork(new FakeProjectRepository([project("p1", "Shop")]), new FakeDiagramRepository());
const terraform = (uow: FakeUnitOfWork): string => (uow.terraformFiles.stored.get("p1") ?? []).map((f) => f.content).join("\n");
const folder = (uow: FakeUnitOfWork, slug: string): string[] =>
  Object.keys(uow.handoff.files("p1"))
    .filter((path) => path.startsWith(`code/${slug}/`))
    .map((path) => path.slice(`code/${slug}/`.length))
    .sort();

async function blockOf(uow: FakeUnitOfWork, slug: string): Promise<HandoffBlock> {
  const found = (await getHandoff(uow, "p1")).blocks.find((b) => b.slug === slug);
  if (!found) throw new Error(`no block with folder ${slug}`);
  return found;
}

const PYTHON = { kind: "cloudFunctions", runtime: "python313" } as const;
const MY_SERVER = "// my own server\n";
const MY_FUNCTION = "export const handler = (_req, res) => res.send('mine');\n";

const api = node("api", "cloudRun", "Api");
const worker = node("worker", "cloudFunctions", "Worker");
const report = withProps(node("report", "cloudFunctions", "Report"), PYTHON);
const jobs = node("jobs", "pubsub", "Jobs");
const orders = node("orders", "firestore", "Orders");

const REPLACEABLE = [
  { kind: "cloudRun", entry: "server.mjs", mine: MY_SERVER, starter: "createServer(" },
  { kind: "cloudFunctions", entry: "index.mjs", mine: MY_FUNCTION, starter: "async function handle(" },
] as const;

describe("Google Cloud sync", () => {
  test("the first save creates the starters and docs", async () => {
    const uow = newUow();
    await saveDiagram(uow, "p1", withNodes([api, worker, report, jobs, node("lb", "cloudLoadBalancing", "Front door")]));
    expect(Object.keys(uow.handoff.files("p1")).sort()).toEqual([
      "HANDOFF.md",
      "code/api/Dockerfile",
      "code/api/HANDOFF.md",
      "code/api/package.json",
      "code/api/server.mjs",
      "code/jobs/HANDOFF.md",
      "code/report/HANDOFF.md",
      "code/report/main.py",
      "code/report/requirements.txt",
      "code/worker/HANDOFF.md",
      "code/worker/index.mjs",
      "code/worker/package.json",
    ]);
  });

  test("untouched starters follow the connections", async () => {
    const uow = newUow();
    await saveDiagram(uow, "p1", withNodes([api, worker]));
    expect(uow.handoff.files("p1")["code/api/server.mjs"]).toContain("Nothing in the diagram calls it yet");
    await saveDiagram(uow, "p1", withNodes([api, worker, jobs, orders], [edge("jobs", "api"), edge("jobs", "worker"), edge("api", "orders")]));
    const files = uow.handoff.files("p1");
    for (const path of ["code/api/server.mjs", "code/worker/index.mjs"]) {
      expect(files[path]).toContain('Receives each message of Pub/Sub "Jobs" as an HTTP POST');
      expect(files[path]).not.toContain("Nothing in the diagram calls it yet");
    }
    expect(files["code/api/server.mjs"]).toContain("process.env.ORDERS_DATABASE");
  });

  test("edited files are never overwritten, while their untouched siblings follow the diagram", async () => {
    const uow = newUow();
    await saveDiagram(uow, "p1", withNodes([api, worker]));
    uow.handoff.edit("p1", "code/api/server.mjs", MY_SERVER);
    uow.handoff.edit("p1", "code/worker/index.mjs", MY_FUNCTION);
    const changed = withNodes([withProps(api, { kind: "cloudRun", containerPort: 9090 }), worker, jobs], [edge("jobs", "api"), edge("jobs", "worker")]);
    await saveDiagram(uow, "p1", changed);
    await saveDiagram(uow, "p1", changed);
    const files = uow.handoff.files("p1");
    expect(files["code/api/server.mjs"]).toBe(MY_SERVER);
    expect(files["code/worker/index.mjs"]).toBe(MY_FUNCTION);
    expect(files["code/api/Dockerfile"]).toContain("(9090)");
  });

  test("starter files the engineer deleted are not recreated by the next save", async () => {
    const uow = newUow();
    await saveDiagram(uow, "p1", withNodes([api, worker]));
    uow.handoff.edit("p1", "code/api/Dockerfile", null);
    uow.handoff.edit("p1", "code/worker/package.json", null);
    const changed = withNodes([withProps(api, { kind: "cloudRun", containerPort: 9090 }), worker, jobs], [edge("jobs", "worker")]);
    await saveDiagram(uow, "p1", changed);
    expect(folder(uow, "api")).toEqual(["HANDOFF.md", "package.json", "server.mjs"]);
    expect(folder(uow, "worker")).toEqual(["HANDOFF.md", "index.mjs"]);
  });

  test.todo("starter files the engineer deleted stay deleted after two or more saves");

  test("switching runtime replaces an untouched starter and keeps an edited one", async () => {
    const uow = newUow();
    const edited = node("edited", "cloudFunctions", "Edited");
    await saveDiagram(uow, "p1", withNodes([worker, edited]));
    uow.handoff.edit("p1", "code/edited/index.mjs", MY_FUNCTION);
    await saveDiagram(uow, "p1", withNodes([withProps(worker, PYTHON), withProps(edited, PYTHON)]));
    const files = uow.handoff.files("p1");
    expect(folder(uow, "worker")).toEqual(["HANDOFF.md", "main.py", "requirements.txt"]);
    expect(files["code/worker/main.py"]).toContain("def _handle(request):");
    expect(files["code/edited/index.mjs"]).toBe(MY_FUNCTION);
    expect(files["code/edited/main.py"]).toContain("def _handle(request):");
  });

  test("renaming a block keeps its folder, so Terraform keeps reading the same code", async () => {
    const uow = newUow();
    await saveDiagram(uow, "p1", withNodes([api, worker]));
    await saveDiagram(uow, "p1", withNodes([node("api", "cloudRun", "Storefront"), node("worker", "cloudFunctions", "Billing")]));
    expect(folder(uow, "api")).toEqual(["Dockerfile", "HANDOFF.md", "package.json", "server.mjs"]);
    expect(folder(uow, "worker")).toEqual(["HANDOFF.md", "index.mjs", "package.json"]);
    expect(folder(uow, "storefront")).toEqual([]);
    expect(folder(uow, "billing")).toEqual([]);
    expect((await getHandoff(uow, "p1")).blocks.map((b) => [b.label, b.slug])).toEqual([
      ["Storefront", "api"],
      ["Billing", "worker"],
    ]);
    const tf = terraform(uow);
    expect(tf).toContain("${var.code_dir}/api");
    expect(tf).toContain("${var.code_dir}/worker");
    expect(tf).not.toContain("${var.code_dir}/storefront");
    expect(tf).not.toContain("${var.code_dir}/billing");
  });

  test("a removed block leaves its folder only when someone edited it", async () => {
    const uow = newUow();
    await saveDiagram(uow, "p1", withNodes([api, node("run", "cloudRun", "Edited run"), node("fn", "cloudFunctions", "Edited function"), jobs]));
    uow.handoff.edit("p1", "code/edited-run/server.mjs", MY_SERVER);
    uow.handoff.edit("p1", "code/edited-function/index.mjs", MY_FUNCTION);
    await saveDiagram(uow, "p1", withNodes([]));
    const files = uow.handoff.files("p1");
    expect(folder(uow, "api")).toEqual([]);
    expect(folder(uow, "jobs")).toEqual([]);
    expect(files["code/edited-run/server.mjs"]).toBe(MY_SERVER);
    expect(files["code/edited-function/index.mjs"]).toBe(MY_FUNCTION);
    expect(files["code/edited-run/HANDOFF.md"]).toContain("no longer in the diagram");
    expect(files["code/edited-function/HANDOFF.md"]).toContain("no longer in the diagram");
    expect((await getHandoff(uow, "p1")).orphans.map((o) => o.slug).sort()).toEqual(["edited-function", "edited-run"]);
  });

  test.each(REPLACEABLE)("a new $kind never takes the folder of a removed one", async ({ kind, entry, mine, starter }) => {
    const uow = newUow();
    await saveDiagram(uow, "p1", withNodes([node("old", kind, "Api")]));
    uow.handoff.edit("p1", `code/api/${entry}`, mine);
    await saveDiagram(uow, "p1", withNodes([]));
    await saveDiagram(uow, "p1", withNodes([node("new", kind, "Api")]));
    const files = uow.handoff.files("p1");
    expect(files[`code/api/${entry}`]).toBe(mine);
    expect(files[`code/api-2/${entry}`]).toContain(starter);
    expect((await blockOf(uow, "api-2")).nodeId).toBe("new");
  });

  test.each(REPLACEABLE)("a $kind that replaces another in the same save gets its own folder", async ({ kind, entry, mine, starter }) => {
    const uow = newUow();
    await saveDiagram(uow, "p1", withNodes([node("old", kind, "Api")]));
    uow.handoff.edit("p1", `code/api/${entry}`, mine);
    await saveDiagram(uow, "p1", withNodes([node("new", kind, "Api")]));
    const files = uow.handoff.files("p1");
    expect(files[`code/api/${entry}`]).toBe(mine);
    expect(files["code/api/HANDOFF.md"]).toContain("no longer in the diagram");
    expect(files[`code/api-2/${entry}`]).toContain(starter);
    const view = await getHandoff(uow, "p1");
    expect(view.blocks).toHaveLength(1);
    expect(view.blocks[0]).toMatchObject({ nodeId: "new", slug: "api-2", placeholder: true });
    expect(view.orphans.map((o) => o.slug)).toEqual(["api"]);
    expect(terraform(uow)).toContain("${var.code_dir}/api-2");
  });
});

describe("Google Cloud placeholders", () => {
  const CASES = [
    { block: api, slug: "api", entry: "server.mjs", others: ["package.json", "Dockerfile"], row: "| Api | Cloud Run | code |" },
    { block: worker, slug: "worker", entry: "index.mjs", others: ["package.json"], row: "| Worker | Cloud Functions | code |" },
    { block: report, slug: "report", entry: "main.py", others: ["requirements.txt"], row: "| Report | Cloud Functions | code |" },
  ];

  test.each(CASES)("$slug is a placeholder until $entry changes", async ({ block, slug, entry, others, row }) => {
    const uow = newUow();
    await saveDiagram(uow, "p1", withNodes([block]));
    const before = await blockOf(uow, slug);
    expect(before).toMatchObject({ mode: "code", entryFile: entry, placeholder: true });
    expect(before.doc).toContain(`- **Status:** placeholder code, \`${entry}\` is still the starter\n`);
    expect(uow.handoff.files("p1")["HANDOFF.md"]).toContain(`${row} placeholder |`);

    for (const other of others) uow.handoff.edit("p1", `code/${slug}/${other}`, "edited\n");
    expect((await blockOf(uow, slug)).placeholder).toBe(true);

    uow.handoff.edit("p1", `code/${slug}/${entry}`, "edited\n");
    const after = await blockOf(uow, slug);
    expect(after.placeholder).toBe(false);
    expect(after.doc).toContain("- **Status:** the team's own code\n");
    expect(uow.handoff.files("p1")["HANDOFF.md"]).toContain(`${row} own code |`);
  });

  test.each(CASES)("$slug stops being a placeholder when $entry is deleted", async ({ block, slug, entry }) => {
    const uow = newUow();
    await saveDiagram(uow, "p1", withNodes([block]));
    uow.handoff.edit("p1", `code/${slug}/${entry}`, null);
    expect((await blockOf(uow, slug)).placeholder).toBe(false);
  });

  test("Cloud Run is not a placeholder while it runs an image", async () => {
    const uow = newUow();
    await saveDiagram(uow, "p1", withNodes([withProps(api, { kind: "cloudRun", image: "us-docker.pkg.dev/acme/web/api:v1" })]));
    expect((await blockOf(uow, "api")).placeholder).toBe(false);
    await saveDiagram(uow, "p1", withNodes([api]));
    expect((await blockOf(uow, "api")).placeholder).toBe(true);
  });
});
