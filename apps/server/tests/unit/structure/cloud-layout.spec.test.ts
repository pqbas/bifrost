import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, test } from "bun:test";
import { kindsOfProvider } from "@bifrost/shared";

const ROOT = join(import.meta.dir, "../../../../..");
const SOURCES = ["apps/server/src", "apps/web/src", "packages/shared/src"];

const files = SOURCES.flatMap((source) =>
  readdirSync(join(ROOT, source), { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f) && !/\.(test|spec)\.tsx?$/.test(f))
    .map((f) => `${source}/${f}`),
).sort();

const folders = (path: string): string[] => path.split("/").slice(0, -1);
const cloudOf = (path: string): "aws" | "google" | null => {
  const parts = folders(path);
  if (parts.includes("aws")) return "aws";
  return parts.includes("google") || parts.includes("gcp") ? "google" : null;
};

const inLayer = (source: string, layer: RegExp, cloud: string): boolean =>
  files.some((f) => f.startsWith(`${source}/`) && layer.test(f.slice(source.length)) && folders(f).includes(cloud));

type Link = { target: string; reexport: boolean; names: string[] | "*"; local: string[] };
type Module = { links: Link[]; declared: Set<string> };

const known = new Set(files);
const resolve = (from: string, spec: string): string | null => {
  let base: string;
  if (spec.startsWith(".")) base = join(dirname(from), spec);
  else if (spec.startsWith("#server/")) base = `apps/server/src/${spec.slice("#server/".length)}`;
  else if (spec === "@bifrost/shared" || spec.startsWith("@bifrost/shared/")) base = `packages/shared/src/${spec.slice("@bifrost/shared".length + 1) || "index"}`;
  else if (spec.startsWith("@/")) base = `${from.split("/src/")[0]}/src/${spec.slice(2)}`;
  else return null;
  base = base.replace(/\.(js|jsx|ts|tsx)$/, "");
  return [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find((f) => known.has(f)) ?? null;
};

const namesAndAliases = (list: string): Array<[string, string]> =>
  list
    .split(",")
    .map((part) => part.trim().replace(/^type\s+/, ""))
    .filter(Boolean)
    .map((part) => {
      const [name = "", alias] = part.split(/\s+as\s+/);
      return [name, alias ?? name];
    });

const parsed = new Map<string, Module>();
const moduleOf = (file: string): Module => {
  const cached = parsed.get(file);
  if (cached) return cached;
  const code = readFileSync(join(ROOT, file), "utf8").replace(/^\s*\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
  const links: Link[] = [];
  const statement = /^\s*(import|export)\s+(?:type\s+)?([\w$*{}\s,]*?)\s*(?:from\s*)?["']([^"'\n]+)["']|\bimport\(\s*["']([^"'\n]+)["']/gm;
  for (const [, verb, clause = "", spec, dynamic] of code.matchAll(statement)) {
    const target = resolve(file, spec ?? dynamic ?? "");
    if (!target) continue;
    const found = namesAndAliases(/\{([^}]*)\}/.exec(clause)?.[1] ?? "");
    const fallback = verb === "import" && /^[\w$]+/.test(clause.trim()) ? ["default"] : [];
    links.push({
      target,
      reexport: verb === "export",
      names: clause.includes("*") ? "*" : [...found.map(([name]) => name), ...fallback],
      local: found.map(([, alias]) => alias),
    });
  }
  const declared = new Set<string>();
  for (const [, name] of code.matchAll(/^export\s+(?:declare\s+)?(?:default\s+)?(?:async\s+)?(?:abstract\s+)?(?:const|let|function\*?|class|type|interface|enum)\s+([\w$]+)/gm)) declared.add(name!);
  if (/^export\s+default\b/m.test(code)) declared.add("default");
  for (const [, list] of code.matchAll(/^export\s+(?:type\s+)?\{([^}]*)\}(?!\s*from)/gm)) for (const [, alias] of namesAndAliases(list!)) declared.add(alias);
  const module = { links, declared };
  parsed.set(file, module);
  return module;
};

const originOf = (file: string, name: string, seen = new Set<string>()): string | null => {
  if (seen.has(`${file}#${name}`)) return null;
  seen.add(`${file}#${name}`);
  const { links, declared } = moduleOf(file);
  for (const link of links) {
    const at = link.local.indexOf(name);
    if (at >= 0 && link.names !== "*" && (link.reexport || declared.has(name))) return originOf(link.target, link.names[at]!, seen);
  }
  if (declared.has(name)) return file;
  for (const link of links) {
    const found = link.reexport && link.names === "*" ? originOf(link.target, name, seen) : null;
    if (found) return found;
  }
  return null;
};

const exportsOf = (file: string, seen = new Set<string>()): string[] => {
  if (seen.has(file)) return [];
  seen.add(file);
  const { links, declared } = moduleOf(file);
  return [...declared, ...links.filter((l) => l.reexport).flatMap((l) => (l.names === "*" ? exportsOf(l.target, seen) : l.local))];
};

describe("cloud layout", () => {
  test("every layer with cloud code has both an aws/ and a google/ folder, and no gcp/ folder remains", () => {
    const layers: Array<[string, string, RegExp]> = [
      ["server terraform domain", "apps/server/src", /^\/features\/terraform\/domain\//],
      ["server deploy", "apps/server/src", /deploy/i],
      ["server blocks", "apps/server/src", /\/blocks\//],
      ["shared blocks", "packages/shared/src", /\/blocks\//],
      ["web deploy", "apps/web/src", /deploy/i],
      ["web inspector", "apps/web/src", /\/inspector\//],
    ];
    const missing = layers.flatMap(([name, source, layer]) => ["aws", "google"].filter((c) => !inLayer(source, layer, c)).map((c) => `${name}: ${c}/`));
    const gcpFolders = [...new Set(files.filter((f) => folders(f).includes("gcp")).map((f) => f.slice(0, f.indexOf("/gcp/") + 4)))];
    expect({ missing, gcpFolders }).toEqual({ missing: [], gcpFolders: [] });
  });

  test("the inspector has one file per Google service (13) under a google/ folder, an aws/ folder, and no gcp.ts", () => {
    const inspector = files.filter((f) => f.startsWith("apps/web/src/") && folders(f).includes("inspector"));
    const wanted = kindsOfProvider("gcp").filter((k) => k !== "externalService").length;
    const google = inspector.filter((f) => folders(f).includes("google") && !/\/index\.tsx?$/.test(f));
    expect({
      googleServiceFiles: Math.min(google.length, wanted),
      awsFolder: inspector.some((f) => folders(f).includes("aws")),
      gcpFiles: inspector.filter((f) => /\/gcp\.tsx?$/.test(f)),
    }).toEqual({ googleServiceFiles: wanted, awsFolder: true, gcpFiles: [] });
  });

  test("the external service block has common code in a blocks folder outside aws/ and google/, in server and shared", () => {
    const common = (source: string): boolean =>
      files.some((f) => f.startsWith(`${source}/`) && f.includes("/blocks/") && /external/i.test(f) && cloudOf(f) === null);
    expect({ server: common("apps/server/src"), shared: common("packages/shared/src") }).toEqual({ server: true, shared: true });
  });

  test("common code has no condition that names a cloud: the list of offending lines is empty", () => {
    const name = `["'](?:aws|gcp|google)["']`;
    const condition = new RegExp(`[!=]==?\\s*${name}|${name}\\s*[!=]==?|\\bcase\\s+${name}|\\.(?:includes|has)\\(\\s*${name}`);
    const offenders = files
      .filter((f) => cloudOf(f) === null)
      .flatMap((f) =>
        readFileSync(join(ROOT, f), "utf8")
          .split("\n")
          .flatMap((line, i) => (condition.test(line) && !/^\s*(\/\/|\*|\/\*)/.test(line) ? [`${f}:${i + 1}`] : [])),
      );
    expect({ offenders }).toEqual({ offenders: [] });
  });

  test("no file of one cloud imports code of the other, directly or through a re-export: the list is empty", () => {
    const offenders = new Set<string>();
    for (const file of files) {
      const cloud = cloudOf(file);
      if (!cloud) continue;
      for (const { names, target } of moduleOf(file).links) {
        const used = names === "*" ? exportsOf(target) : names;
        for (const path of [target, ...used.map((n) => originOf(target, n))]) {
          const other = path ? cloudOf(path) : null;
          if (other && other !== cloud) offenders.add(`${file} -> ${path}`);
        }
      }
    }
    expect({ offenders: [...offenders].sort() }).toEqual({ offenders: [] });
  });
});
