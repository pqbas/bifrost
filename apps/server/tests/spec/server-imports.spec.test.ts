// Black-box scenarios for the #server/* subpath imports (see docs/config.md, "Server imports").
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const root = resolve(import.meta.dir, "..", "..", "..", "..");
const server = join(root, "apps", "server");

const isDeep = (path: string) => path.startsWith(".") && path.split("/").filter((s) => s === "..").length >= 2;

/** Module paths a file imports, re-exports or mocks. Comments, regexes and the content of other strings never count. */
function modulePaths(file: string): string[] {
  const text = readFileSync(file, "utf8");
  const token = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\x60(?:\\[\s\S]|[^\x60\\])*\x60|(?<=(?:[(,=:[!&|?{};+>]|\breturn)\s*)\/(?![/*])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\//g;
  const specifierPosition = /(?<![.\w])(?:from|import|import\s*\(|require\s*\(|(?:mock\.module|jest\.mock|vi\.mock)\s*\()\s*$/;
  const found: string[] = [];
  let code = "";
  let last = 0;
  for (const match of text.matchAll(token)) {
    code += text.slice(last, match.index);
    last = match.index + match[0].length;
    if (match[0].startsWith("//") || match[0].startsWith("/*")) code += " ";
    else {
      if (!match[0].startsWith("/") && !match[0].includes("\x24{") && specifierPosition.test(code.slice(-40))) found.push(match[0].slice(1, -1));
      code += "_";
    }
  }
  return found;
}

test("no code file under apps/server/src or apps/server/tests has a module path with two or more '..' (offenders is [])", () => {
  const offenders: string[] = [];
  for (const dir of ["src", "tests"]) {
    for (const name of new Bun.Glob("**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}").scanSync(join(server, dir))) {
      if (name.includes("node_modules/")) continue;
      const file = join(server, dir, name);
      const deep = modulePaths(file).filter(isDeep);
      if (deep.length) offenders.push(`${relative(root, file)}: ${deep[0]}`);
    }
  }
  expect({ count: offenders.length, offenders: offenders.sort().slice(0, 15) }).toEqual({ count: 0, offenders: [] });
});

test("apps/server/package.json declares '#server/*' and '#server/features/deploy/domain/deployment.js' resolves to its .ts file in src", () => {
  const pkg = JSON.parse(readFileSync(join(server, "package.json"), "utf8"));
  let resolved: string;
  try {
    resolved = relative(root, Bun.resolveSync("#server/features/deploy/domain/deployment.js", server));
  } catch {
    resolved = "not resolved";
  }
  expect({ declared: "#server/*" in (pkg.imports ?? {}), resolved }).toEqual({
    declared: true,
    resolved: "apps/server/src/features/deploy/domain/deployment.ts",
  });
});

test("root CLAUDE.md has the 'Server imports' bullet under Rules", () => {
  const rules = readFileSync(join(root, "CLAUDE.md"), "utf8").split(/^## /m).find((s) => s.startsWith("Rules")) ?? "";
  const bullet = rules.split("\n").find((line) => line.startsWith("- **Server imports:**")) ?? "missing";
  expect({ bullet }).toEqual({
    bullet: "- **Server imports:** import server modules with `#server/…`, never with `../../` or deeper.",
  });
});

describe("the structure test in apps/server/tests/unit/structure, run over probe files", () => {
  const probes: Record<string, string> = {
    "apps/server/src/zz-qa-probe-static.ts": `import { a } from "../../qa-missing.js";\nexport const b = a;\n`,
    "apps/server/tests/zz-qa-probe-dynamic.ts": `export const load = () => import("../../qa-missing.js");\n`,
    "apps/server/src/zz-qa-probe-reexport.ts": `export type { A } from '../../../qa-missing.js';\n`,
    "apps/server/src/zz-qa-probe-typeimport.ts": `export type A = import("../../qa-missing.js").A;\n`,
    "apps/server/tests/zz-qa-probe-mock.ts": `import { mock } from "bun:test";\nmock.module(\n  "../../qa-missing.js",\n  () => ({}),\n);\n`,
    "apps/server/src/zz-qa-probe-require.ts": "export const a = require(`../../qa-missing.js`);\n",
    "apps/server/src/zz-qa-probe-allowed.ts": [
      `// import x from "../../qa-comment.js"`,
      `import { join } from "node:path";`,
      `export * from "./qa-missing.js";`,
      `export * as up from "../qa-missing.js";`,
      `export const dir = join(import.meta.dir, "../../src");`,
      `export const text = 'import a from "../../a.js"';`,
      `export const path = () => require.resolve("../../qa-missing");`,
      `export const url = () => new URL("../../qa-missing", import.meta.url);`,
      ``,
    ].join("\n"),
  };
  let output = "";

  beforeAll(() => {
    for (const [path, body] of Object.entries(probes)) writeFileSync(join(root, path), body, { flag: "wx" });
    const run = Bun.spawnSync([process.execPath, "test", "./apps/server/tests/unit/structure"], { cwd: root });
    output = run.stdout.toString() + run.stderr.toString();
  }, 60_000);

  afterAll(() => {
    for (const path of Object.keys(probes)) if (existsSync(join(root, path))) rmSync(join(root, path));
  });

  const named = (...names: string[]) =>
    Object.fromEntries(names.map((n) => [n, Object.keys(probes).some((p) => p.includes(`probe-${n}.ts`) && output.includes(p))]));

  test("a src file gaining a static '../../' import is named by its path from the repo root", () => {
    expect(named("static")).toEqual({ static: true });
  });

  test("a tests file gaining a dynamic import('../../…') is named by its path from the repo root", () => {
    expect(named("dynamic")).toEqual({ dynamic: true });
  });

  test("files with a deep re-export, type import(), multi-line mock.module or template require() are each named", () => {
    expect(named("reexport", "typeimport", "mock", "require")).toEqual({
      reexport: true,
      typeimport: true,
      mock: true,
      require: true,
    });
  });

  test("a file with only './', '../' imports and '../../' text is not named, while a deep import file is", () => {
    expect(named("static", "allowed")).toEqual({ static: true, allowed: false });
  });
});
