import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const REPO = resolve(import.meta.dir, "../../../..");
const SRC = join(REPO, "apps/web/src");
const RULE = "- **No side-stripe callouts:** never style a notice with a colored `border-left` or `border-right` accent.";

const ALLOWED_SIDE_BORDERS = [
  { file: "terraform/terraform.css", selector: /\.tf-line(?![\w-])/ },
  { file: "deploy/deploy.css", selector: /^\.pl-icon\.pl-waiting(?![\w-])/ },
];

function innermostRules(css: string): { selectors: string[]; body: string }[] {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...clean.matchAll(/([^{};]+)\{([^{}]*)\}/g)].map((m) => ({
    selectors: m[1]!.split(",").map((s) => s.trim().replace(/\s+/g, " ")),
    body: m[2]!,
  }));
}

const NAMED_WIDTHS: Record<string, number> = { thin: 1, medium: 3, thick: 5 };
const widthOf = (token: string): number | null => {
  if (token in NAMED_WIDTHS) return NAMED_WIDTHS[token]!;
  const length = /^(\d*\.?\d+)(px|r?em)?$/.exec(token);
  return length ? Number(length[1]) * (length[2]?.endsWith("em") ? 16 : 1) : null;
};

function drawsWideSideBorder(body: string): boolean {
  return body.split(";").some((declaration) => {
    const match = /^\s*border-(?:left|right)(?:-width)?\s*:\s*([\s\S]+?)\s*(?:!important)?\s*$/i.exec(declaration);
    if (!match) return false;
    const tokens = match[1]!.toLowerCase().split(/\s+(?![^(]*\))/);
    if (tokens.some((t) => t === "none" || t === "hidden" || t === "transparent")) return false;
    const explicitWidth = tokens.map(widthOf).find((w) => w !== null);
    const hasLineStyle = tokens.some((t) => /^(solid|dashed|dotted|double)$/.test(t));
    return (explicitWidth ?? (hasLineStyle ? NAMED_WIDTHS.medium! : 0)) > 1;
  });
}

const offendersIn = (file: string, css: string): string[] =>
  innermostRules(css)
    .filter((rule) => drawsWideSideBorder(rule.body))
    .flatMap((rule) =>
      rule.selectors
        .filter((s) => !ALLOWED_SIDE_BORDERS.some((allowed) => allowed.file === file && allowed.selector.test(s)))
        .map((s) => `${file} ${s}`),
    );

test("no CSS rule in apps/web/src sets a colored border-left or border-right wider than 1px, except .tf-line and .pl-icon.pl-waiting (offenders is []), and an added one is named by its selector", async () => {
  const files = await Array.fromAsync(new Bun.Glob("**/*.css").scan(SRC));
  const found = await Promise.all(files.sort().map(async (file) => offendersIn(file, await readFile(join(SRC, file), "utf8"))));
  const added = offendersIn("deploy/deploy.css", ".added { border-left: 3px solid var(--danger); } .divider { border-left: 1px solid var(--line); }");
  expect({ scannedFiles: files.length > 0, added, offenders: found.flat() }).toEqual({
    scannedFiles: true,
    added: ["deploy/deploy.css .added"],
    offenders: [],
  });
});

test("CLAUDE.md lists the 'No side-stripe callouts' bullet, word for word, under ## Rules (hasRule is true)", async () => {
  const section = (await readFile(join(REPO, "CLAUDE.md"), "utf8")).split(/^## /m).find((part) => part.startsWith("Rules")) ?? "";
  expect({ hasRule: section.split("\n").includes(RULE) }).toEqual({ hasRule: true });
});
