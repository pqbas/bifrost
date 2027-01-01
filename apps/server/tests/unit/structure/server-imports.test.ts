import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "bun:test";
import {
  isCallExpression,
  isExportDeclaration,
  isExternalModuleReference,
  isIdentifier,
  isImportDeclaration,
  isImportTypeNode,
  isLiteralTypeNode,
  isNoSubstitutionTemplateLiteral,
  isPropertyAccessExpression,
  isStringLiteral,
  type Node,
  NodeFlags,
  SyntaxKind,
} from "typescript/ast";
import { API } from "typescript/async";

const ROOT = join(import.meta.dir, "../../../../..");
const SOURCES = ["apps/server/src", "apps/server/tests"];
const CODE_FILE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const MOCKERS = new Set(["mock.module", "jest.mock", "vi.mock"]);

const api = new API();
afterAll(() => api.close());

const loadsOrMocksModule = (callee: Node): boolean => {
  if (callee.kind === SyntaxKind.ImportKeyword) return true;
  if (isIdentifier(callee)) return callee.text === "require";
  return isPropertyAccessExpression(callee) && isIdentifier(callee.expression) && MOCKERS.has(`${callee.expression.text}.${callee.name.text}`);
};

const comesFromJSDoc = (node: Node): boolean => (node.flags & NodeFlags.Reparsed) !== 0;

const moduleSpecifierOf = (node: Node): Node | undefined => {
  if (comesFromJSDoc(node)) return undefined;
  if (isImportDeclaration(node) || isExportDeclaration(node)) return node.moduleSpecifier;
  if (isExternalModuleReference(node)) return node.expression;
  if (isImportTypeNode(node)) return isLiteralTypeNode(node.argument) ? node.argument.literal : undefined;
  return isCallExpression(node) && loadsOrMocksModule(node.expression) ? node.arguments[0] : undefined;
};

const climbsTwoFolders = (path: string): boolean => path.startsWith(".") && path.split("/").filter((part) => part === "..").length >= 2;

const deepImports = async (fileName: string, text: string): Promise<string[]> => {
  const found: string[] = [];
  const visit = (node: Node): void => {
    const specifier = moduleSpecifierOf(node);
    if (specifier && (isStringLiteral(specifier) || isNoSubstitutionTemplateLiteral(specifier)) && climbsTwoFolders(specifier.text)) found.push(specifier.text);
    node.forEachChild(visit);
  };
  const retained = await api.createSourceFile(fileName, text);
  try {
    visit(retained.sourceFile);
  } finally {
    await retained.dispose();
  }
  return found;
};

const failWithUntruncatedList = (offenders: string[]): never => {
  throw new Error(`Import these with #server/… or #tests/… instead of a deep relative path:\n${offenders.join("\n")}`);
};

describe("server imports", () => {
  test("no file under apps/server/src or apps/server/tests reaches a module two or more folders up", async () => {
    const files = SOURCES.flatMap((source) =>
      readdirSync(join(ROOT, source), { recursive: true, encoding: "utf8" })
        .filter((file) => CODE_FILE.test(file))
        .map((file) => `${source}/${file}`),
    ).sort();
    expect(files.length).toBeGreaterThan(0);

    const offenders: string[] = [];
    for (const file of files) {
      const paths = await deepImports(file, readFileSync(join(ROOT, file), "utf8"));
      offenders.push(...paths.map((path) => `${file}: ${path}`));
    }
    if (offenders.length > 0) failWithUntruncatedList(offenders);
  }, 30_000);

  test.each([
    ["import", `import { x } from "../../x.js";`],
    ["type import", `import type { X } from "../../x.js";`],
    ["side-effect import", `import "../../x.js";`],
    ["re-export", `export { x } from "../../x.js";`],
    ["star re-export", `export * from "../../x.js";`],
    ["type re-export", `export type { X } from "../../x.js";`],
    ["import() call", `const x = await import("../../x.js");`],
    ["import() type", `type X = import("../../x.js").X;`],
    ["typeof import() type", `type X = typeof import("../../x.js");`],
    ["require", `const x = require("../../x.js");`],
    ["import = require", `import x = require("../../x.js");`],
    ["mock.module", `mock.module("../../x.js", () => ({}));`],
    ["jest.mock", `jest.mock("../../x.js");`],
    ["vi.mock", `vi.mock("../../x.js");`],
    ["single quotes", `import { x } from '../../x.js';`],
    ["template without placeholders", "const x = await import(`../../x.js`);"],
    ["line breaks", `mock.module(\n  "../../x.js",\n  () => ({}),\n);`],
    ["leading ./", `import { x } from "./../../x.js";`],
    ["no file name", `import { x } from "../..";`],
  ])("not allowed: %s", async (_, code) => {
    expect(await deepImports("sample.ts", code)).toHaveLength(1);
  });

  test("a deeper path is reported as written", async () => {
    expect(await deepImports("sample.tsx", `import { x } from "../../../../x.js";`)).toEqual(["../../../../x.js"]);
  });

  test.each([
    ["same folder", `import { x } from "./x.js";`],
    ["one level up", `import { x } from "../x.js"; export * from "../y.js";`],
    ["aliases and packages", `import { x } from "#server/x.js"; import { y } from "#tests/y.js"; import { z } from "@bifrost/shared";`],
    ["comments", `// import "../../x.js";\n/** import("../../x.js") */`],
    ["file system path", `const dir = join(import.meta.dir, "../../src");`],
    ["code inside a string", 'const code = `import { x } from "../../x.js";`;'],
    ["require.resolve", `require.resolve("../../x.js");`],
    ["import.meta.resolve", `import.meta.resolve("../../x.js");`],
    ["new URL", `new URL("../../x.js", import.meta.url);`],
    ["reference", `/// <reference path="../../x.d.ts" />`],
    ["declare module", `declare module "../../x.js" {}`],
    ["computed path", 'await import(`../../${name}.js`); require(path); mock.module("../../" + name, () => ({}));'],
  ])("allowed: %s", async (_, code) => {
    expect(await deepImports("sample.ts", code)).toEqual([]);
  });

  test("allowed: an import in a JSDoc comment of a JavaScript file", async () => {
    const code = `/** @type {import("../../x.js").X} */\nexport const x = 1;\n/** @import { Y } from "../../y.js" */`;
    expect(await deepImports("sample.js", code)).toEqual([]);
  });
});
