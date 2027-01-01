import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { DIAGRAM_VERSION, parseDiagram, type Diagram } from "@bifrost/shared";
import { emptyManifest } from "../../src/features/handoff/domain/model.js";
import { planHandoff } from "../../src/features/handoff/domain/sync.js";

const root = join(import.meta.dir, "../..");
const preload = "./tests/spec/google-handoff.mutants.ts";
const TIMEOUT = 600_000;

const KINDS = ["gcpApiGateway", "cloudLoadBalancing", "cloudRun", "cloudFunctions", "firestore", "cloudSql", "memorystore", "cloudStorage", "pubsub", "eventarc", "cloudScheduler", "workflows", "vertexAi"] as const;
type Mutant = { type: string; kind?: string; source?: string; file?: string; part?: string };

const testFiles = (dirs: string[]): string[] =>
  dirs.flatMap((d) =>
    readdirSync(join(root, "tests", d, "handoff"), { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".test.ts") && !f.endsWith("hostile-names.test.ts"))
      .map((f) => `./${relative(root, join(root, "tests", d, "handoff", f))}`),
  );

async function passes(mutant: Mutant, dirs = ["unit", "integration"]): Promise<boolean> {
  const run = Bun.spawn([process.execPath, "test", "--preload", preload, ...testFiles(dirs)], {
    cwd: root,
    env: { ...process.env, HANDOFF_MUTANT: JSON.stringify(mutant) },
    stdout: "ignore",
    stderr: "ignore",
  });
  return (await run.exited) === 0;
}

async function unnoticed(mutants: Array<[string, Mutant]>, dirs?: string[]): Promise<string[]> {
  expect({ handoffTestsPassUnbroken: await passes({ type: "none" }, dirs) }).toEqual({ handoffTestsPassUnbroken: true });
  const survived: string[] = [];
  const queue = [...mutants];
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) if (await passes(next[1], dirs)) survived.push(next[0]);
    }),
  );
  return survived.sort();
}

const node = (id: string, kind: string, properties?: object): unknown => ({ id, kind, name: `${kind} ${id}`, position: { x: 0, y: 0 }, ...(properties ? { properties: { kind, ...properties } } : {}) });
const diagramOf = (nodes: unknown[], edges: Array<[string, string]> = []): Diagram | null => {
  const parsed = parseDiagram({ version: DIAGRAM_VERSION, name: "Shop", nodes, edges: edges.map(([source, target]) => ({ id: `${source}-${target}`, source, target })), zones: [] });
  return parsed.ok ? parsed.diagram : null;
};

function blockFiles(diagram: Diagram, block: string): Array<{ name: string; content: string }> {
  const plan = planHandoff({ diagram, projectName: "Shop", snapshot: { projectFolder: "/p", codeFolder: "/p/code", manifest: emptyManifest(), folders: {}, target: { region: null, account: null } } });
  const plain = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]/g, "");
  return plan.write.writes
    .filter((w) => w.path.startsWith("code/") && plain(w.path.split("/")[1]!) === plain(block))
    .map((w) => ({ name: w.path.split("/").pop()!, content: w.content }));
}

const starters = (diagram: Diagram, block: string): Array<{ name: string; content: string }> => blockFiles(diagram, block).filter((f) => f.name !== "HANDOFF.md");

const variants: Record<string, Array<object | undefined>> = { cloudFunctions: [undefined, { runtime: "python313" }] };
const starterFiles: Array<[string, string]> = KINDS.flatMap((kind) => {
  const names = (variants[kind] ?? [undefined]).flatMap((props) => starters(diagramOf([node("a", kind, props)])!, `${kind} a`).map((f) => f.name));
  return [...new Set(names)].map((file): [string, string] => [kind, file]);
});
const codeKinds = [...new Set(starterFiles.map(([kind]) => kind))];
const folderKinds = KINDS.filter((kind) => blockFiles(diagramOf([node("a", kind)])!, `${kind} a`).length > 0);

const triggers: Array<[string, string]> = KINDS.flatMap((source) =>
  codeKinds.flatMap((target): Array<[string, string]> => {
    const nodes = [node("s", source), node("t", target)];
    const wired = diagramOf(nodes, [["s", "t"]]);
    if (!wired) return [];
    const same = JSON.stringify(starters(wired, `${target} t`)) === JSON.stringify(starters(diagramOf(nodes)!, `${target} t`));
    return same ? [] : [[source, target]];
  }),
);

describe("Google Cloud handoff protection", () => {
  test(
    "breaking the HANDOFF.md of any Google Cloud block with a code/ folder (blank, or written as if it had no connections) makes a handoff test fail (unnoticed: [])",
    async () => {
      const mutants = folderKinds.flatMap((kind): Array<[string, Mutant]> => [
        [`${kind} doc blanked`, { type: "blank-doc", kind }],
        [`${kind} doc ignores connections`, { type: "doc-without-connections", kind }],
      ]);
      expect({ folderBlocksFound: folderKinds.length > 0 }).toEqual({ folderBlocksFound: true });
      expect({ unnoticedDocBreaks: await unnoticed(mutants) }).toEqual({ unnoticedDocBreaks: [] });
    },
    TIMEOUT,
  );

  test(
    "removing the blocks, flows (lines with →), build order or links from a Google Cloud project HANDOFF.md makes a handoff test fail (unnoticed: [])",
    async () => {
      const mutants = ["blank", "flows", "order", "links"].map((part): [string, Mutant] => [`project doc ${part}`, { type: "project-doc", part }]);
      expect({ unnoticedProjectDocBreaks: await unnoticed(mutants) }).toEqual({ unnoticedProjectDocBreaks: [] });
    },
    TIMEOUT,
  );

  test(
    "replacing any Google Cloud starter file (each file of each runtime, with and without connections) with {} makes a handoff test fail (unnoticed: [])",
    async () => {
      const mutants: Array<[string, Mutant]> = [
        ...starterFiles.map(([kind, file]): [string, Mutant] => [`${kind} ${file}`, { type: "blank-starter", kind, file }]),
        ...codeKinds.map((kind): [string, Mutant] => [`${kind} starter with no connections`, { type: "lone-starter", kind }]),
      ];
      expect({ codeBlocksFound: codeKinds.length > 0 }).toEqual({ codeBlocksFound: true });
      expect({ unnoticedStarterBreaks: await unnoticed(mutants) }).toEqual({ unnoticedStarterBreaks: [] });
    },
    TIMEOUT,
  );

  test(
    "generating a Google Cloud starter as if one of its trigger arrows did not exist makes a handoff test fail, for every trigger that changes the starter (unnoticed: [])",
    async () => {
      const mutants = triggers.map(([source, kind]): [string, Mutant] => [`${source} → ${kind}`, { type: "trigger-ignored", source, kind }]);
      expect({ triggersFound: triggers.length > 0 }).toEqual({ triggersFound: true });
      expect({ unnoticedTriggerBreaks: await unnoticed(mutants) }).toEqual({ unnoticedTriggerBreaks: [] });
    },
    TIMEOUT,
  );

  test(
    "adding an index.mjs to the folder of any Google Cloud block that has a code/ folder but ships no starter makes a handoff test fail (unnoticed: [])",
    async () => {
      const mutants = folderKinds.filter((k) => !codeKinds.includes(k)).map((kind): [string, Mutant] => [kind, { type: "extra-starter", kind }]);
      expect({ unnoticedExtraFiles: await unnoticed(mutants) }).toEqual({ unnoticedExtraFiles: [] });
    },
    TIMEOUT,
  );

  test(
    "breaking any Google Cloud sync rule on a later save (no update, overwrite or recreate, rename moves folder, removal deletes nothing, new block takes old folder) makes a handoff test fail (unnoticed: [])",
    async () => {
      const mutants = ["no-starter-update", "rewrite-starters", "rename-moves-folder", "removal-keeps-everything", "new-block-takes-old-folder"].map((type): [string, Mutant] => [type, { type }]);
      expect({ unnoticedSyncBreaks: await unnoticed(mutants) }).toEqual({ unnoticedSyncBreaks: [] });
    },
    TIMEOUT,
  );

  test(
    "reporting every Google Cloud code block as always, or as never, running its starter code makes a handoff test fail (unnoticed: [])",
    async () => {
      const mutants = ["always", "never"].map((part): [string, Mutant] => [`${part} placeholder`, { type: "placeholder", part }]);
      expect({ unnoticedPlaceholderBreaks: await unnoticed(mutants) }).toEqual({ unnoticedPlaceholderBreaks: [] });
    },
    TIMEOUT,
  );

  test(
    "tests/integration/handoff alone fails when a saved Google Cloud project gets blank docs, blank starters or overwritten code on disk (unnoticed: [])",
    async () => {
      const perKind: Array<[string, Mutant]> = [
        ...codeKinds.map((kind): [string, Mutant] => [`${kind} doc blank on disk`, { type: "blank-doc", kind }]),
        ...codeKinds.map((kind): [string, Mutant] => [`${kind} starter blank on disk`, { type: "blank-starter", kind }]),
      ];
      const survived = await unnoticed([...perKind, ["edited code overwritten on disk", { type: "rewrite-starters" }]], ["integration"]);
      const sortsNoKindNoticed = ["doc blank on disk", "starter blank on disk"].filter((sort) => survived.filter((l) => l.endsWith(sort)).length === codeKinds.length);
      expect({ unnoticedOnDisk: [...sortsNoKindNoticed, ...survived.filter((l) => l.startsWith("edited"))] }).toEqual({ unnoticedOnDisk: [] });
    },
    TIMEOUT,
  );
});
