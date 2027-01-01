import { mock } from "bun:test";
import { join } from "node:path";
import type { Diagram } from "@bifrost/shared";

const src = join(import.meta.dir, "../../src/features/handoff");
const syncPath = join(src, "domain/sync.ts");
const servicePath = join(src, "services/handoff.ts");
const sync = { ...(await import(syncPath)) };
const service = { ...(await import(servicePath)) };
const { emptyManifest } = await import(join(src, "domain/model.ts"));

type Write = { path: string; content: string };
type Node = Diagram["nodes"][number];
const mutant = JSON.parse(process.env.HANDOFF_MUTANT ?? '{"type":"none"}') as { type: string; kind?: string; source?: string; file?: string; part?: string };

const GOOGLE = new Set(["gcpApiGateway", "cloudLoadBalancing", "cloudRun", "cloudFunctions", "firestore", "cloudSql", "memorystore", "cloudStorage", "pubsub", "eventarc", "cloudScheduler", "workflows", "vertexAi"]);
const isGoogle = (d: Diagram): boolean => d.nodes.length > 0 && d.nodes.every((n) => GOOGLE.has(n.kind) || n.kind === "externalService");

let previous: Node[] | undefined;
let lastWasGoogle = false;

const fresh = (input: any, diagram: Diagram): any => sync.planHandoff({ ...input, diagram, snapshot: { ...input.snapshot, manifest: emptyManifest(), folders: {} } });
const blockFolder = (path: string): string => path.split("/").slice(0, 2).join("/") + "/";
const isStarter = (w: Write): boolean => w.path.startsWith("code/") && !w.path.endsWith("/HANDOFF.md");

function foldersOfKind(input: any, kind: string): Set<string> {
  const d: Diagram = input.diagram;
  const ids = new Set(d.nodes.filter((n) => n.kind === kind).map((n) => n.id));
  const without = { ...d, nodes: d.nodes.filter((n) => !ids.has(n.id)), edges: d.edges.filter((e) => !ids.has(e.source) && !ids.has(e.target)) };
  const kept = new Set((fresh(input, without).write.writes as Write[]).map((w) => w.path));
  return new Set((fresh(input, d).write.writes as Write[]).filter((w) => w.path.startsWith("code/") && !kept.has(w.path)).map((w) => blockFolder(w.path)));
}

const title = (content: string): string => content.split("\n")[0] + "\n";

function breakPart(doc: string, part: string): string {
  if (part === "blank") return title(doc);
  if (part === "flows") return doc.split("\n").filter((l) => !l.includes("→")).join("\n");
  if (part === "links") return doc.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
  return doc.replace(/## Build order[\s\S]*?(?=\n## |$)/, "");
}

function planHandoff(input: any): any {
  const diagram: Diagram = input.diagram;
  const first = JSON.stringify(input.snapshot.manifest) === JSON.stringify(emptyManifest());
  const before = first ? undefined : previous;
  previous = diagram.nodes;
  lastWasGoogle = isGoogle(diagram) || (diagram.nodes.length === 0 && lastWasGoogle);
  let plan = sync.planHandoff(input);
  if (!lastWasGoogle) return plan;
  const writes = (): Write[] => plan.write.writes;
  const setWrites = (next: Write[]): void => {
    plan = { ...plan, write: { ...plan.write, writes: next } };
  };
  const has = (kind: string): boolean => diagram.nodes.some((n) => n.kind === kind);
  const kind = mutant.kind ?? "";

  switch (mutant.type) {
    case "blank-doc":
    case "doc-without-connections": {
      if (!has(kind)) break;
      const folders = foldersOfKind(input, kind);
      const bare = mutant.type === "blank-doc" ? undefined : new Map((sync.planHandoff({ ...input, diagram: { ...diagram, edges: [] } }).write.writes as Write[]).map((w) => [w.path, w.content]));
      setWrites(writes().map((w) => (folders.has(blockFolder(w.path)) && w.path.endsWith("/HANDOFF.md") ? { ...w, content: bare ? (bare.get(w.path) ?? w.content) : title(w.content) } : w)));
      break;
    }
    case "project-doc": {
      setWrites(writes().map((w) => (w.path === "HANDOFF.md" ? { ...w, content: breakPart(w.content, mutant.part!) } : w)));
      if (typeof plan.view?.projectDoc === "string") plan = { ...plan, view: { ...plan.view, projectDoc: breakPart(plan.view.projectDoc, mutant.part!) } };
      break;
    }
    case "blank-starter":
    case "lone-starter": {
      if (!has(kind)) break;
      const ids = new Set(diagram.nodes.filter((n) => n.kind === kind).map((n) => n.id));
      if (mutant.type === "lone-starter" && diagram.edges.some((e) => ids.has(e.source) || ids.has(e.target))) break;
      const folders = foldersOfKind(input, kind);
      const hit = (w: Write): boolean => folders.has(blockFolder(w.path)) && isStarter(w) && (!mutant.file || w.path.endsWith(`/${mutant.file}`));
      setWrites(writes().map((w) => (hit(w) ? { ...w, content: "{}\n" } : w)));
      break;
    }
    case "trigger-ignored": {
      const kindOf = new Map(diagram.nodes.map((n) => [n.id, n.kind as string]));
      const arrows = diagram.edges.filter((e) => kindOf.get(e.source) === mutant.source && kindOf.get(e.target) === kind);
      if (arrows.length === 0) break;
      const folders = foldersOfKind(input, kind);
      const without = sync.planHandoff({ ...input, diagram: { ...diagram, edges: diagram.edges.filter((e) => !arrows.includes(e)) } });
      const other = new Map((without.write.writes as Write[]).map((w) => [w.path, w.content]));
      setWrites(writes().map((w) => (folders.has(blockFolder(w.path)) && isStarter(w) ? { ...w, content: other.get(w.path) ?? w.content } : w)));
      break;
    }
    case "extra-starter": {
      if (!has(kind)) break;
      setWrites([...writes(), ...[...foldersOfKind(input, kind)].map((f) => ({ ...writes()[0]!, path: `${f}index.mjs`, content: "extra\n" }))]);
      break;
    }
    case "no-starter-update": {
      if (!first) setWrites(writes().filter((w) => !isStarter(w)));
      break;
    }
    case "rewrite-starters": {
      if (first) break;
      const all = (fresh(input, diagram).write.writes as Write[]).filter(isStarter);
      setWrites([...writes().filter((w) => !all.some((a) => a.path === w.path)), ...all]);
      break;
    }
    case "rename-moves-folder": {
      if (!diagram.nodes.some((n) => before?.some((p) => p.id === n.id && p.name !== n.name))) break;
      const moved = (fresh(input, diagram).write.writes as Write[]).filter((w) => w.path.startsWith("code/"));
      setWrites([...writes(), ...moved.filter((m) => !writes().some((w) => w.path === m.path))]);
      break;
    }
    case "removal-keeps-everything": {
      if (!before?.some((p) => !diagram.nodes.some((n) => n.id === p.id))) break;
      const emptied = Object.fromEntries(Object.entries(plan.write).map(([k, v]) => [k, k !== "writes" && Array.isArray(v) ? [] : v]));
      plan = { ...plan, write: emptied };
      break;
    }
    case "new-block-takes-old-folder": {
      const reused = before?.some((p) => !diagram.nodes.some((n) => n.id === p.id) && diagram.nodes.some((n) => n.name === p.name && !before.some((q) => q.id === n.id)));
      if (reused) setWrites(fresh(input, diagram).write.writes as Write[]);
      break;
    }
    case "placeholder": {
      if (Array.isArray(plan.view?.blocks)) plan = { ...plan, view: { ...plan.view, blocks: plan.view.blocks.map((b: any) => ({ ...b, placeholder: mutant.part === "always" })) } };
      break;
    }
  }
  return plan;
}

async function getHandoff(...args: unknown[]): Promise<any> {
  const result = await service.getHandoff(...args);
  if (mutant.type !== "placeholder" || !lastWasGoogle) return result;
  return { ...result, blocks: result.blocks.map((b: any) => (b.entryFile ? { ...b, placeholder: mutant.part === "always" } : b)) };
}

mock.module(syncPath, () => ({ ...sync, planHandoff }));
mock.module(servicePath, () => ({ ...service, getHandoff }));
